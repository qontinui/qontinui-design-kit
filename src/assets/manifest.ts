/**
 * Read `design/assets.json` into its types, or refuse it with every problem at
 * once. What the file system must answer (does the file exist, is its hash
 * right, does it sit in its folder) is `check`'s; everything the text alone
 * can answer is here, so `compile`, `sync` and `check` refuse the same things.
 */
import fs from "node:fs";
import path from "node:path";
import { ManifestError, type Finding } from "./findings.js";
import { globToRegExp } from "./glob.js";
import { CATEGORIES, MEDIA_TYPE_TABLE, type Category } from "./media-types.js";
import { extensionOf, rowOf } from "./recognise.js";
import { SPDX_IDS } from "./spdx.js";
import {
  ASSETS_SCHEMA_VERSION,
  EXCLUDE_REASONS,
  FONT_PROVIDERS,
  FRAMEWORKS,
  LIBRARY_KINDS,
  LICENCE_WORDS,
  MANAGED_FORMATS,
  ORIGINS,
  UNKNOWN,
  type AssetFile,
  type AssetsDocument,
  type Exclusion,
  type FrameworkPlacedFile,
  type Library,
  type LogoIdentity,
  type ManagedDirectory,
} from "./types.js";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** The manifest's file name, beside `language.dtcg.json`. */
export const ASSETS_FILE = "assets.json";

/** The keys of a file entry, in the order `init` and `sync` write them. */
export const FILE_KEYS = [
  "path",
  "category",
  "role",
  "title",
  "family",
  "used_for",
  "alt",
  "decorative",
  "required_by",
  "sha256",
  "bytes",
  "origin",
  "licence",
  "licence_note",
  "licence_file",
  "ai_generated",
  "source",
] as const;

const TOP_KEYS = ["schema_version", "title", "framework", "identity", "files", "framework_placed", "managed_elsewhere", "libraries", "excluded"];

/**
 * Why a path may not stand in a manifest, or null. A path is relative to the
 * app root and never leaves it: the readers of `compiled.json` hand out the
 * files it names.
 */
export function pathProblem(p: string): string | null {
  if (p.includes("\\")) return "is written with a backslash; separate the parts with /";
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) return "is an absolute path; write it relative to the app root";
  const parts = p.split("/");
  if (parts.includes("..")) return "leaves the app root; only files below the app root may be declared";
  if (parts.some((x) => x === "" || x === ".")) return "has an empty or \".\" part; write the plain path from the app root";
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(p)) return "holds a control character";
  return null;
}

const oneOf = (xs: readonly string[]): string => xs.join(", ");

class Reader {
  readonly findings: Finding[] = [];
  constructor(
    private readonly file: string,
    private readonly needHashes: boolean,
  ) {}

  add(rule: string, message: string): void {
    this.findings.push({ file: this.file, rule, message });
  }

  /** A required, non-empty string. */
  text(o: Json, key: string, at: string): string {
    const v = o[key];
    if (typeof v === "string" && v.trim() !== "") return v.trim();
    this.add("missing-field", `${at} has no ${key}. Add it${UNKNOWN_HINT[key] ?? ""}.`);
    return "";
  }

  optionalText(o: Json, key: string, at: string): string | undefined {
    if (o[key] === undefined) return undefined;
    const v = o[key];
    if (typeof v === "string" && v.trim() !== "") return v.trim();
    this.add("bad-value", `${at} has an empty ${key}. Write it, or leave the key out.`);
    return undefined;
  }

  choice<T extends string>(o: Json, key: string, allowed: readonly T[], at: string, rule = "bad-value"): T {
    const v = o[key];
    if (typeof v === "string" && (allowed as readonly string[]).includes(v)) return v as T;
    if (v === undefined) this.add(rule === "bad-value" ? "missing-field" : rule, `${at} has no ${key}. Use one of: ${oneOf(allowed)}.`);
    else this.add(rule, `${at} has the ${key} ${JSON.stringify(v)}, which is not known. Use one of: ${oneOf(allowed)}.`);
    return allowed[0] as T;
  }

  keys(o: Json, allowed: readonly string[], at: string): void {
    for (const k of Object.keys(o)) {
      if (!allowed.includes(k) && !k.startsWith("$")) this.add("unknown-key", `${at} has the unknown key ${JSON.stringify(k)}. Remove it, or correct its spelling; the keys are ${oneOf(allowed)}.`);
    }
  }

  list(o: Json, key: string): { entry: Json; at: string }[] {
    const v = o[key];
    if (v === undefined) return [];
    if (!Array.isArray(v)) {
      this.add("bad-value", `${key} is not a list. Write [] when there is nothing to list.`);
      return [];
    }
    const out: { entry: Json; at: string }[] = [];
    v.forEach((entry: unknown, i) => {
      if (isObject(entry)) out.push({ entry, at: `${key}[${i}]` });
      else this.add("bad-value", `${key}[${i}] is not an object.`);
    });
    return out;
  }

  /** A path inside the app root. */
  path(o: Json, key: string, at: string): string {
    const p = this.text(o, key, at);
    const why = p === "" ? null : pathProblem(p);
    if (why !== null) this.add("outside-app", `${at} names ${JSON.stringify(p)}, which ${why}.`);
    return p;
  }

  /** `origin`, `licence`, `licence_note` and `ai_generated`, which a file and a library share. */
  rights(o: Json, at: string): Pick<AssetFile, "origin" | "licence" | "licence_note" | "ai_generated"> {
    const origin = this.choice(o, "origin", ORIGINS, at);
    const licence = this.text(o, "licence", at);
    if (licence !== "" && !(LICENCE_WORDS as readonly string[]).includes(licence) && !SPDX_IDS.has(licence)) {
      this.add("bad-licence", `${at} has the licence ${JSON.stringify(licence)}, which is not an SPDX id. Use own, commercial (with a licence_note), unknown, or an id from https://spdx.org/licenses such as OFL-1.1.`);
    }
    const note = this.optionalText(o, "licence_note", at);
    if (licence === "commercial" && (note === undefined || note === UNKNOWN)) this.add("missing-licence-note", `${at} has a commercial licence and no licence_note. Write in one sentence what was licensed and from whom.`);
    const ai = o["ai_generated"];
    if (ai === undefined) this.add("missing-field", `${at} has no ai_generated. Write true, false, or null when it is not known.`);
    else if (typeof ai !== "boolean" && ai !== null) this.add("bad-value", `${at} has the ai_generated ${JSON.stringify(ai)}. Write true, false, or null when it is not known.`);
    return { origin, licence, ...(note !== undefined ? { licence_note: note } : {}), ai_generated: typeof ai === "boolean" ? ai : null };
  }

  asset(o: Json, index: string): AssetFile {
    const p = this.path(o, "path", index);
    const at = p === "" ? index : p;
    const row = p === "" ? null : rowOf(p);
    if (p !== "" && row === null) {
      const known = MEDIA_TYPE_TABLE.flatMap((r) => Object.keys(r.extensions));
      this.add("not-media", `${at} is not a media file. Remove the entry; media files end in ${oneOf(known)}.`);
    }
    const category = this.choice<Category>(o, "category", CATEGORIES, at, "unknown-category");
    if (row !== null && (CATEGORIES as readonly unknown[]).includes(o["category"]) && !row.categories.includes(category)) {
      this.add("wrong-category", `${at} is a ${row.label}, and its category is ${category}. Use ${row.categories.join(" or ")}.`);
    }
    const font = row?.type === "font";
    const family = this.optionalText(o, "family", at);
    if (font && family === undefined && o["family"] === undefined) this.add("missing-field", `${at} is a font and has no family. Write the family's name as the stylesheet spells it, or unknown.`);
    if (!font && o["family"] !== undefined) this.add("bad-value", `${at} has a family, and only a font has one. Remove it.`);

    const alt = this.optionalText(o, "alt", at);
    const decorative = o["decorative"];
    if (decorative !== undefined && decorative !== true) this.add("bad-value", `${at} has the decorative value ${JSON.stringify(decorative)}. Write true, or leave it out and write alt.`);
    if (font) {
      if (o["alt"] !== undefined || decorative !== undefined) this.add("bad-value", `${at} is a font, which has no text alternative. Remove alt and decorative.`);
    } else if (o["alt"] === undefined && decorative === undefined) {
      this.add("missing-alt", `${at} has neither alt nor decorative. Write what a person who cannot see it needs to know as alt, or "decorative": true.`);
    } else if (o["alt"] !== undefined && decorative === true) {
      this.add("bad-value", `${at} has both alt and decorative. Keep one.`);
    }

    const sha = o["sha256"];
    const bytes = o["bytes"];
    if (sha === undefined || bytes === undefined) {
      if (this.needHashes) this.add("missing-hash", `${at} has no ${sha === undefined ? "sha256" : "bytes"}. Run \`design-kit assets sync\`.`);
    }
    if (sha !== undefined && (typeof sha !== "string" || !/^[0-9a-f]{64}$/.test(sha))) this.add("bad-value", `${at} has a sha256 that is not 64 lowercase hex digits. Remove it and run \`design-kit assets sync\`.`);
    if (bytes !== undefined && (typeof bytes !== "number" || !Number.isInteger(bytes) || bytes < 0)) this.add("bad-value", `${at} has a bytes value that is not a whole number. Remove it and run \`design-kit assets sync\`.`);

    const licenceFile = o["licence_file"] === undefined ? undefined : this.path(o, "licence_file", at);
    const role = this.optionalText(o, "role", at);
    const source = this.optionalText(o, "source", at);
    return {
      path: p,
      category,
      ...(role !== undefined ? { role } : {}),
      title: this.text(o, "title", at),
      used_for: this.text(o, "used_for", at),
      ...(alt !== undefined ? { alt } : {}),
      ...(decorative === true ? { decorative: true as const } : {}),
      sha256: typeof sha === "string" ? sha : "",
      bytes: typeof bytes === "number" ? bytes : 0,
      ...this.rights(o, at),
      ...(licenceFile !== undefined ? { licence_file: licenceFile } : {}),
      ...(source !== undefined ? { source } : {}),
      ...(family !== undefined ? { family } : {}),
    };
  }

  identity(o: Json): LogoIdentity {
    const id = o["identity"];
    const help = `Write the logo's path (with "state": "in_use" when it ships and nobody decided it), or "undecided" with stands_in (what shows instead), or "none" with a reason.`;
    if (!isObject(id) || typeof id["logo"] !== "string" || id["logo"].trim() === "") {
      this.add("missing-logo", `identity.logo is missing. ${help}`);
      return { logo: "none", reason: "" };
    }
    this.keys(id, ["logo", "state", "stands_in", "reason"], "identity");
    const logo = id["logo"].trim();
    const standsIn = this.optionalText(id, "stands_in", "identity");
    const reason = this.optionalText(id, "reason", "identity");
    const state = id["state"];
    if (state !== undefined && (logo === "undecided" || logo === "none")) this.add("bad-value", `identity.state belongs to a logo that is named. Remove it.`);
    else if (state !== undefined && state !== "in_use") this.add("bad-value", `identity.state is ${JSON.stringify(state)}. The one value is "in_use": the logo ships, and nobody decided it. Leave it out of a decided logo.`);
    else if (state !== undefined && logo.startsWith("design/sources/")) this.add("bad-value", `identity.state says that the logo ${logo} is in use, and nothing in design/sources/ ships. Name the file that ships.`);
    if (logo === "undecided") {
      if (standsIn === undefined) this.add("missing-reason", `identity.logo is "undecided" without stands_in. Write what shows instead of a logo, for example "The name as text".`);
      if (reason !== undefined) this.add("bad-value", `identity.reason belongs to "none". An undecided logo has stands_in.`);
      return { logo, stands_in: standsIn ?? "" };
    }
    if (logo === "none") {
      if (reason === undefined) this.add("missing-reason", `identity.logo is "none" without a reason. Write why the product has no logo.`);
      if (standsIn !== undefined) this.add("bad-value", `identity.stands_in belongs to "undecided". A product without a logo has a reason.`);
      return { logo, reason: reason ?? "" };
    }
    if (standsIn !== undefined || reason !== undefined) this.add("bad-value", `identity names the logo ${logo} and also has ${standsIn !== undefined ? "stands_in" : "reason"}. Remove it.`);
    return state === "in_use" ? { logo, state } : { logo };
  }
}

const UNKNOWN_HINT: Readonly<Record<string, string>> = {
  used_for: ", as one plain sentence, or write unknown",
  licence: ": own, commercial, unknown or an SPDX id",
  title: ", or write unknown",
};

export interface ParseOptions {
  /** The manifest's path relative to the app root, for the messages. Default `design/assets.json`. */
  file?: string;
  /** Refuse an entry without `sha256` or `bytes`. `sync`, which fills them, passes false. Default true. */
  needHashes?: boolean;
}

/** Validate a parsed `design/assets.json`. Throws `ManifestError` listing every problem. */
export function parseAssets(raw: unknown, opts: ParseOptions = {}): AssetsDocument {
  const r = new Reader(opts.file ?? `design/${ASSETS_FILE}`, opts.needHashes ?? true);
  const fail = (): never => {
    throw new ManifestError(r.findings);
  };
  if (!isObject(raw)) {
    r.add("bad-manifest", "is not a JSON object. Run `design-kit assets init` in an app that has none yet.");
    return fail();
  }
  if (raw["schema_version"] !== ASSETS_SCHEMA_VERSION) {
    r.add("bad-manifest", `has the schema_version ${JSON.stringify(raw["schema_version"])}. This design-kit reads version ${ASSETS_SCHEMA_VERSION}.`);
    return fail();
  }
  if (raw["apps"] !== undefined) {
    if (raw["apps"] !== "none") r.add("bad-value", `has the apps value ${JSON.stringify(raw["apps"])}. The one value is "none", for a repo without an app; an app leaves the key out.`);
    r.keys(raw, ["schema_version", "apps", "reason"], `a manifest with "apps"`);
    const reason = typeof raw["reason"] === "string" ? raw["reason"].trim() : "";
    if (reason === "") r.add("missing-reason", `says "apps": "none" without a reason. Write why this repo has no app.`);
    if (r.findings.length > 0) return fail();
    return { schema_version: ASSETS_SCHEMA_VERSION, apps: "none", reason };
  }

  r.keys(raw, TOP_KEYS, "the manifest");
  const title = r.text(raw, "title", "the manifest");
  const framework = r.choice(raw, "framework", FRAMEWORKS, "the manifest");
  const identity = r.identity(raw);

  const files = r.list(raw, "files").map(({ entry, at }): AssetFile => {
    r.keys(entry, FILE_KEYS.filter((k) => k !== "required_by"), at);
    return r.asset(entry, at);
  });
  const placed = r.list(raw, "framework_placed").map(({ entry, at }): FrameworkPlacedFile => {
    r.keys(entry, FILE_KEYS, at);
    const asset = r.asset(entry, at);
    const requiredBy = r.optionalText(entry, "required_by", asset.path || at);
    if (requiredBy === undefined) r.add("missing-reason", `${asset.path || at} is framework_placed without required_by. Write in one sentence what requires the file at this path.`);
    return { ...asset, required_by: requiredBy ?? "" };
  });

  const managed = r.list(raw, "managed_elsewhere").map(({ entry, at }): ManagedDirectory => {
    r.keys(entry, ["directory", "manifest", "format"], at);
    return { directory: r.path(entry, "directory", at), manifest: r.path(entry, "manifest", at), format: r.choice(entry, "format", MANAGED_FORMATS, at) };
  });

  const libraries = r.list(raw, "libraries").map(({ entry, at }): Library => {
    r.keys(entry, ["kind", "name", "used_for", "origin", "licence", "licence_note", "ai_generated", "family", "provider"], at);
    const name = r.text(entry, "name", at);
    const label = name === "" ? at : `the library ${name}`;
    const kind = r.choice(entry, "kind", LIBRARY_KINDS, label);
    const family = r.optionalText(entry, "family", label);
    if (kind === "font" && entry["family"] === undefined) r.add("missing-field", `${label} is a font and has no family. Write the family's name as the stylesheet spells it.`);
    if (kind !== "font" && entry["family"] !== undefined) r.add("bad-value", `${label} has a family, and only a font has one. Remove it.`);
    const provider = entry["provider"] === undefined ? undefined : r.choice(entry, "provider", FONT_PROVIDERS, label);
    if (kind !== "font" && provider !== undefined) r.add("bad-value", `${label} has a provider, and only a font has one. Remove it.`);
    return { kind, name, used_for: r.text(entry, "used_for", label), ...r.rights(entry, label), ...(family !== undefined ? { family } : {}), ...(provider !== undefined ? { provider } : {}) };
  });

  const excluded = r.list(raw, "excluded").map(({ entry, at }): Exclusion => {
    r.keys(entry, ["glob", "reason"], at);
    const glob = r.path(entry, "glob", at);
    return { glob, reason: r.choice(entry, "reason", EXCLUDE_REASONS, glob === "" ? at : `the exclusion ${glob}`, "missing-reason") };
  });

  const declared = [...files, ...placed];
  const seen = new Set<string>();
  for (const { path: p } of declared) {
    if (p === "") continue;
    if (seen.has(p)) r.add("duplicate-path", `${p} is declared twice. Keep one entry.`);
    seen.add(p);
    const owner = managed.find((m) => m.directory !== "" && p.startsWith(m.directory + "/"));
    if (owner) r.add("two-owners", `${p} is declared here, and ${owner.manifest} owns ${owner.directory}/. Remove the entry here.`);
    const out = excluded.find((e) => e.glob !== "" && e.reason !== "published_page" && globToRegExp(e.glob).test(p));
    if (out) r.add("declared-and-excluded", `${p} is declared, and the exclusion ${out.glob} leaves it out. Keep one of the two.`);
  }
  for (const key of ["directory", "manifest"] as const) {
    const names = managed.map((m) => m[key]).filter((x) => x !== "");
    for (const d of new Set(names.filter((x, i) => names.indexOf(x) !== i))) r.add("duplicate-path", `managed_elsewhere names ${d} twice. Keep one entry.`);
  }
  if (identity.logo !== "undecided" && identity.logo !== "none" && !seen.has(identity.logo)) {
    r.add("logo-not-declared", `identity.logo names ${identity.logo}, which has no entry in files or framework_placed. Add the entry, or correct the path.`);
  }

  if (r.findings.length > 0) return fail();
  return { schema_version: ASSETS_SCHEMA_VERSION, title, framework, identity, files, framework_placed: placed, managed_elsewhere: managed, libraries, excluded };
}

export interface ManifestLocation {
  /** The app root. */
  rootDir: string;
  /** The directory of the design source, relative to the app root, with `/`: `design`. */
  designDir: string;
}

export const manifestPath = (at: ManifestLocation): string => `${at.designDir}/${ASSETS_FILE}`;

/** The manifest as JSON, before validation; undefined when the app has none (a file holding `null` is a bad manifest, not an absent one). */
export function readRawAssets(at: ManifestLocation): unknown {
  const file = path.join(at.rootDir, at.designDir, ASSETS_FILE);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new ManifestError([{ file: manifestPath(at), rule: "bad-manifest", message: `cannot be read: ${(e as Error).message}` }]);
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new ManifestError([{ file: manifestPath(at), rule: "bad-manifest", message: `is not JSON: ${(e as Error).message}. Correct the syntax.` }]);
  }
}

/** The app's manifest, validated; null when it has none. */
export function loadAssets(at: ManifestLocation, opts: Omit<ParseOptions, "file"> = {}): AssetsDocument | null {
  const raw = readRawAssets(at);
  return raw === undefined ? null : parseAssets(raw, { ...opts, file: manifestPath(at) });
}

/** The content type of a declared file. The parser has refused any path that has none. */
export const contentTypeOf = (p: string): string => rowOf(p)?.extensions[extensionOf(p)] ?? "application/octet-stream";

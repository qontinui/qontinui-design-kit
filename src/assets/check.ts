/**
 * `design-kit assets check`: does the manifest say what is in the repo? Each
 * finding is one line with the file, the rule and the remedy. A note is
 * printed and never fails the check.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { byFile, type Finding } from "./findings.js";
import { readBase, type TrackedFile } from "./git.js";
import { exclusionsOf, pagesOfBase } from "./exclusions.js";
import { globToRegExp } from "./glob.js";
import { inCategoryFolder, mediaRootOf, sourcesRoot } from "./layout.js";
import { loadAssets, manifestPath, type ManifestLocation } from "./manifest.js";
import { readManaged } from "./managed.js";
import type { CompiledMedia } from "./compiled-types.js";
import { isPlainFile, leadsTo, mediaBehind, touches } from "./links.js";
import { bytesMatch, isLfsPointer, rowOf } from "./recognise.js";
import { mediaTest, nestedOwner, scanApp } from "./scan.js";
import { UNKNOWN, isNoApps, type AssetFile } from "./types.js";

export interface CheckResult {
  findings: Finding[];
  notes: string[];
  /** How many media files of the app git tracks. */
  media: number;
  /** The reason the repo gives for having no app; null for an app. */
  noApps: string | null;
}

/** What a new entry needs, for the remedy of an undeclared file. */
const ENTRY = "path, category, title, used_for, alt or decorative, origin, licence and ai_generated";

/** The facts about a file that are still not known, in words. */
function notKnown(f: Pick<AssetFile, "origin" | "licence" | "ai_generated">): string[] {
  return [
    ...(f.origin === UNKNOWN ? ["origin"] : []),
    ...(f.licence === UNKNOWN ? ["licence"] : []),
    ...(f.ai_generated === null ? ["ai_generated"] : []),
  ];
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Files a person writes: where a picture's name can appear. Lock files and the two generated files are not read. */
const SEARCHED = /\.(?:[cm]?[jt]sx?|json5?|html?|css|scss|sass|less|mdx?|ya?ml|toml|vue|svelte|astro|py|rs|xml|webmanifest|txt|sh|svg)$/i;
const NOT_SEARCHED = /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock)$/;
const MAX_SEARCHED_BYTES = 2 * 1024 * 1024;

/** The shipped files whose name no tracked file of the app mentions. */
function unreferenced(rootDir: string, shipped: readonly AssetFile[], files: readonly TrackedFile[], skip: readonly string[]): string[] {
  const left = new Map(shipped.map((f) => [f.path, f.path.slice(f.path.lastIndexOf("/") + 1)]));
  for (const f of files) {
    if (left.size === 0) break;
    if (f.kind !== "file" || skip.includes(f.path) || !SEARCHED.test(f.path) || NOT_SEARCHED.test(f.path)) continue;
    const abs = path.join(rootDir, f.path);
    if (fs.statSync(abs).size > MAX_SEARCHED_BYTES) continue;
    const text = fs.readFileSync(abs, "utf8");
    for (const [p, name] of left) if (p !== f.path && text.includes(name)) left.delete(p);
  }
  return [...left.keys()].sort();
}

export interface CheckOptions extends ManifestLocation {
  /** Compare with this ref: a file that is new since then may not have facts that are not known. */
  base?: string | null;
}

export function checkAssets(opts: CheckOptions): CheckResult {
  const { rootDir } = opts;
  const manifestFile = manifestPath(opts);
  const sources = sourcesRoot(opts);
  const findings: Finding[] = [];
  const notes: string[] = [];
  const add = (file: string, rule: string, message: string): void => void findings.push({ file, rule, message });
  const noteNested = (nested: readonly string[]): void => {
    for (const n of nested) notes.push(`${n}/ is an app of its own, because it has its own design/ folder. Its files are not checked here.`);
  };

  const doc = loadAssets(opts);
  if (doc === null) {
    const { media, nested } = scanApp(rootDir, { mediaRoot: null, sources });
    noteNested(nested);
    add(manifestFile, "missing-manifest", `this app has no media manifest, and git tracks ${count(media.length, "media file", "media files")} here. Run \`design-kit assets init\` to write one.`);
    return { findings, notes, media: media.length, noApps: null };
  }
  if (isNoApps(doc)) return { findings, notes, media: 0, noApps: doc.reason };

  const mediaRoot = mediaRootOf(doc.framework, opts);
  const { files, media, nested, misplaced, links } = scanApp(rootDir, { mediaRoot, sources });
  const tracked = new Map(files.map((f) => [f.path, f]));
  const placed = new Set(doc.framework_placed.map((f) => f.path));
  const declared = [...doc.files, ...doc.framework_placed];
  const declaredPaths = new Set(declared.map((f) => f.path));
  const leftOut = exclusionsOf(doc.excluded, files.map((f) => f.path), mediaRoot);

  const isMedia = mediaTest({ mediaRoot, sources });

  noteNested(nested);
  for (const n of misplaced) {
    add(`${n}/design`, "app-in-media-root", `it makes ${n}/ an app of its own, which would leave files of ${mediaRoot}/ out of this check. Move this folder out of ${n}/, or delete it.`);
  }

  for (const l of links) {
    if (touches(l.path, mediaRoot)) {
      const what = l.kind === "submodule" ? "a submodule" : l.resolves ? "a link to a directory" : "a link that leads to nothing here";
      add(l.path, "linked-directory", `it is ${what}, and git does not list what is behind it, so everything there would ship unchecked. Put the files themselves in ${mediaRoot}/.`);
    } else if (l.kind === "symlink" && l.resolves) {
      // A published page excuses no link: what it leads to is not the page's, and no one would count it.
      const behind = mediaBehind(rootDir, l.path, (p, abs) => isMedia(p, abs) && leftOut(p)?.page !== null);
      if (behind === "media") add(l.path, "linked-directory", `it is a link to a directory that holds media, and git does not list what is behind it. Put the files themselves ${leftOut(l.path)?.page ? "there. A published page excuses no link" : `in the app, or exclude ${l.path}/** in ${manifestFile} with its reason`}.`);
      if (behind === "unknown") notes.push(`${l.path} is a link to a directory, and a part of it cannot be read. Whether it holds media is not known.`);
    } else if (l.kind === "submodule") {
      notes.push(`${l.path} is a submodule. Its files are not checked here.`);
    } else {
      notes.push(`${l.path} is a link that leads to nothing here. Whether it leads to media elsewhere is not known.`);
    }
  }

  const named = new Set<string>();
  const managed: { media: CompiledMedia; manifest: string; open: string[] }[] = [];
  for (const m of doc.managed_elsewhere) {
    const read = readManaged(rootDir, m);
    findings.push(...read.findings);
    for (const f of [...read.media.map((x) => x.path), ...read.findings.map((x) => x.file)]) named.add(f);
    if (!named.has(m.manifest) && !tracked.has(m.manifest)) {
      add(m.manifest, "managed-disagrees", `it describes ${m.directory}/, and git does not track it as a file of this app, so no one else has it. Run \`git add ${m.manifest}\`.`);
    }
    for (const f of read.media) {
      if (!tracked.has(f.path)) add(f.path, "managed-disagrees", `${m.manifest} names this file, and git does not track it, so no one else has it. Run \`git add ${f.path}\`.`);
      managed.push({ media: f, manifest: m.manifest, open: read.notRecorded.get(f.path) ?? [] });
    }
  }

  const pages = new Map<string, number>();
  const notAPage = (p: string): string => {
    const e = doc.excluded.find((x) => x.reason === "published_page" && globToRegExp(x.glob).test(p));
    return e ? ` The exclusion ${e.glob} does not cover it: a published page is a folder with an index.html that the glob matches too, and it neither holds ${mediaRoot}/ nor is inside it.` : "";
  };
  for (const { path: p } of media) {
    if (declaredPaths.has(p)) continue;
    const label = rowOf(p)?.label ?? "media file";
    const owner = doc.managed_elsewhere.find((m) => p.startsWith(m.directory + "/"));
    if (owner) {
      if (!named.has(p)) add(p, "managed-disagrees", `${owner.manifest} owns ${owner.directory}/ and does not name this file. Publish it from qontinui-studio, or move it to the media root and declare it in ${manifestFile}.`);
      continue;
    }
    const out = leftOut(p);
    if (out) {
      if (out.page !== null) pages.set(out.page, (pages.get(out.page) ?? 0) + 1);
      if (p.startsWith(mediaRoot + "/")) add(p, "excluded-but-ships", `the exclusion ${out.glob} leaves it out, and everything in ${mediaRoot}/ ships. Move it out of ${mediaRoot}/, or declare it and narrow the exclusion.`);
      continue;
    }
    add(p, "undeclared-file", `${manifestFile} has no entry for this ${label}. Add one (${ENTRY}) and run \`design-kit assets sync\`, or delete the file.${notAPage(p)}`);
  }

  for (const f of declared) {
    const inNested = nestedOwner(f.path, nested);
    if (inNested !== null) {
      add(f.path, "in-nested-app", `it belongs to the app in ${inNested}/, which has its own design/. Declare it in ${inNested}/${manifestFile} and remove the entry here.`);
      continue;
    }
    if (!placed.has(f.path) && !inCategoryFolder(f.path, f.category, mediaRoot, sources)) {
      add(f.path, "outside-folder", `its category is ${f.category}, and it is not in ${mediaRoot}/${f.category}/. Move it there (an original that does not ship goes to ${sources}/${f.category}/), or list it under framework_placed if a framework requires this path.`);
    }
    const abs = path.join(rootDir, f.path);
    const known = tracked.get(f.path);
    // Before its target is looked at: a link is refused whether or not it leads anywhere.
    if (known?.kind === "symlink") {
      add(f.path, "symlink", `it is a link, not a file. Put the file itself at this path.`);
      continue;
    }
    const behind = links.find((l) => f.path === l.path || f.path.startsWith(l.path + "/"));
    if (behind) {
      add(f.path, "symlink", `${behind.path === f.path ? `it is a ${behind.kind === "submodule" ? "submodule" : "link"}, not a file` : `it lies behind ${behind.path}, which is a ${behind.kind === "submodule" ? "submodule" : "link"}`}. Put the file itself at this path.`);
      continue;
    }
    const to = leadsTo(abs);
    if (to === "nothing") {
      add(f.path, "missing-file", `${manifestFile} declares it, and it does not exist. Restore the file, correct the path, or remove the entry.`);
      continue;
    }
    if (to === "directory") {
      add(f.path, "missing-file", `it is a directory, and ${manifestFile} declares it as a file. Correct the path, or remove the entry.`);
      continue;
    }
    if (known === undefined) add(f.path, "missing-file", `it exists here, and git does not track it, so no one else has it. Run \`git add ${f.path}\`.`);
    const bytes = fs.readFileSync(abs);
    if (isLfsPointer(bytes)) {
      add(f.path, "wrong-content", `it is a Git LFS pointer, not the ${rowOf(f.path)?.label ?? "file"} itself. Run \`git lfs pull\`, or commit the file without LFS.`);
      continue;
    }
    if (!bytesMatch(f.path, bytes)) add(f.path, "wrong-content", `its content is not what its name says. Export it again in that format, or give it the ending of the format it has.`);
    if (createHash("sha256").update(bytes).digest("hex") !== f.sha256) {
      add(f.path, "hash-differs", `its content changed since ${manifestFile} was written. Check that its origin, licence and ai_generated are still true, then run \`design-kit assets sync\`.`);
    } else if (bytes.length !== f.bytes) {
      add(f.path, "size-differs", `it has ${bytes.length} bytes, and ${manifestFile} says ${f.bytes}. Run \`design-kit assets sync\`.`);
    }
  }
  for (const f of declared) {
    if (f.licence_file === undefined) continue;
    if (!tracked.has(f.licence_file)) {
      add(f.path, "missing-licence-file", `it names the licence text ${f.licence_file}, which git does not track as a file of this app. Add that file, or correct licence_file.`);
    } else if (!isPlainFile(rootDir, f.licence_file)) {
      add(f.path, "missing-licence-file", `it names the licence text ${f.licence_file}, which is a link, so the text may not be in the repo. Replace the link with the text itself.`);
    }
  }

  if (opts.base !== undefined && opts.base !== null) {
    // Git can hash a plain file only. Anything else has its own finding above.
    const isFile = (p: string): boolean => tracked.get(p)?.kind === "file";
    const present = declared.filter((f) => isFile(f.path));
    const owned = managed.filter((x) => isFile(x.media.path));
    const base = readBase(rootDir, opts.base, [...present, ...owned.map((x) => x.media)].map((f) => f.path));
    // No one here vouched for a file of a published page, so its place there does not make it an old one.
    // Read only when a file's rights are not known, and once.
    let inPage: ((p: string) => boolean) | undefined;
    const pagesThen = (): ((p: string) => boolean) => {
      const known = pagesOfBase(base.textOf(manifestFile), base.files, { mediaRoot, sources });
      if (!known) notes.push(`${manifestFile} is not JSON in ${opts.base}, so whether a file was part of a published page there is not known. Each of its files counts as an old one.`);
      return known ?? (() => false);
    };
    const counts = (at: string | null): boolean => at === null || !(inPage ??= pagesThen())(at);
    const isNew = (p: string): boolean => !(base.hasPath(p) && counts(p)) && !base.placesOf(p).some(counts);
    for (const { media: f, manifest, open } of owned) {
      if (open.length === 0 || !isNew(f.path)) continue;
      add(f.path, "new-file-not-known", `it is new since ${opts.base}, and ${manifest} does not record its ${open.join(" or its ")}. Publish it again from qontinui-studio, which records both for a picture whose terms were reviewed.`);
    }
    for (const f of present) {
      const gaps = notKnown(f);
      if (gaps.length === 0 || !isNew(f.path)) continue;
      add(f.path, "new-file-not-known", `it is new since ${opts.base}, and its ${gaps.join(", ")} ${gaps.length === 1 ? "is" : "are"} not known. Write where it came from, under which licence it may be used, and whether AI made it. Only files older than the manifest may say unknown.`);
    }
  }

  const shipped = doc.files.filter((f) => tracked.has(f.path) && !f.path.startsWith(sources + "/"));
  for (const p of unreferenced(rootDir, shipped, files, [manifestFile, `${opts.designDir}/compiled.json`])) {
    notes.push(`${p}: no tracked file of this app mentions its name. It may be unused, or its path may be built at run time.`);
  }
  if (pages.size > 0) {
    const all = [...pages.values()].reduce((a, b) => a + b, 0);
    const where = [...pages].sort(([a], [b]) => (a < b ? -1 : 1)).map(([folder, n]) => `${folder}/ (${n})`);
    notes.push(`${count(all, "media file is", "media files are")} left out as part of ${count(pages.size, "page", "pages")} that another tool publishes here: ${where.join(", ")}. Nothing is checked about ${all === 1 ? "it" : "them"}.`);
  }
  const everyFile = [...declared, ...managed.map((x) => x.media)];
  const gaps = everyFile.filter((f) => notKnown(f).length > 0).length;
  if (gaps > 0) notes.push(`${count(gaps, "file has", "files have")} an origin, a licence or an AI mark that is not known.`);
  const unwritten =
    declared.filter((f) => f.used_for === UNKNOWN || f.alt === UNKNOWN).length + managed.filter(({ media: f }) => f.alt === null && f.type !== "font").length;
  if (unwritten > 0) notes.push(`${count(unwritten, "file has", "files have")} no used_for or alt written yet.`);
  // A typeface finds its file by the family, so an unknown one reads in compiled.json as no file.
  const unnamed = declared.filter((f) => f.family === UNKNOWN).length;
  if (unnamed > 0) notes.push(`${count(unnamed, "font file has", "font files have")} no family written yet, so no typeface finds ${unnamed === 1 ? "it" : "them"}.`);
  if (doc.title === UNKNOWN) notes.push(`the product has no title in ${manifestFile}.`);
  return { findings: findings.sort(byFile), notes, media: media.length, noApps: null };
}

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
import { globToRegExp } from "./glob.js";
import { inCategoryFolder, mediaRootOf, sourcesRoot } from "./layout.js";
import { loadAssets, manifestPath, type ManifestLocation } from "./manifest.js";
import { readManaged } from "./managed.js";
import { bytesMatch, isLfsPointer, rowOf } from "./recognise.js";
import { nestedOwner, scanApp } from "./scan.js";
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
    if (f.symlink || skip.includes(f.path) || !SEARCHED.test(f.path) || NOT_SEARCHED.test(f.path)) continue;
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

  const doc = loadAssets(opts);
  if (doc === null) {
    const { media } = scanApp(rootDir, [`${sources}/video`]);
    add(manifestFile, "missing-manifest", `this app has no media manifest, and git tracks ${count(media.length, "media file", "media files")} here. Run \`design-kit assets init\` to write one.`);
    return { findings, notes, media: media.length, noApps: null };
  }
  if (isNoApps(doc)) return { findings, notes, media: 0, noApps: doc.reason };

  const mediaRoot = mediaRootOf(doc.framework, opts);
  const { files, media, nested } = scanApp(rootDir, [`${mediaRoot}/video`, `${sources}/video`]);
  const tracked = new Map(files.map((f) => [f.path, f]));
  const placed = new Set(doc.framework_placed.map((f) => f.path));
  const declared = [...doc.files, ...doc.framework_placed];
  const declaredPaths = new Set(declared.map((f) => f.path));
  const excluded = doc.excluded.map((e) => ({ ...e, re: globToRegExp(e.glob) }));

  const named = new Set<string>();
  for (const m of doc.managed_elsewhere) {
    const read = readManaged(rootDir, m);
    findings.push(...read.findings);
    for (const f of [...read.media.map((x) => x.path), ...read.findings.map((x) => x.file)]) named.add(f);
    for (const { path: p } of read.media) {
      const known = tracked.get(p);
      if (known === undefined) add(p, "managed-disagrees", `${m.manifest} names this file, and git does not track it, so no one else has it. Run \`git add ${p}\`.`);
      else if (known.symlink) add(p, "managed-disagrees", `${m.manifest} names it, and it is a link, not a file. Replace it with a copy of the file it points to.`);
    }
  }

  for (const { path: p } of media) {
    if (declaredPaths.has(p)) continue;
    const label = rowOf(p)?.label ?? "media file";
    const owner = doc.managed_elsewhere.find((m) => p.startsWith(m.directory + "/"));
    if (owner) {
      if (!named.has(p)) add(p, "managed-disagrees", `${owner.manifest} owns ${owner.directory}/ and does not name this file. Publish it from qontinui-studio, or move it to the media root and declare it in ${manifestFile}.`);
      continue;
    }
    const out = excluded.find((e) => e.re.test(p));
    if (out) {
      if (p.startsWith(mediaRoot + "/")) add(p, "excluded-but-ships", `the exclusion ${out.glob} leaves it out, and everything in ${mediaRoot}/ ships. Move it out of ${mediaRoot}/, or declare it and narrow the exclusion.`);
      continue;
    }
    add(p, "undeclared-file", `${manifestFile} has no entry for this ${label}. Add one (${ENTRY}) and run \`design-kit assets sync\`, or delete the file.`);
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
    if (!fs.existsSync(abs)) {
      add(f.path, "missing-file", `${manifestFile} declares it, and it does not exist. Restore the file, correct the path, or remove the entry.`);
      continue;
    }
    const known = tracked.get(f.path);
    if (known === undefined) add(f.path, "missing-file", `it exists here, and git does not track it, so no one else has it. Run \`git add ${f.path}\`.`);
    if (known?.symlink) {
      add(f.path, "symlink", `it is a link, not a file. Replace it with a copy of the file it points to.`);
      continue;
    }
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
    if (f.licence_file !== undefined && !tracked.has(f.licence_file)) {
      add(f.path, "missing-licence-file", `it names the licence text ${f.licence_file}, which git does not track. Add that file, or correct licence_file.`);
    }
  }

  if (opts.base !== undefined && opts.base !== null) {
    const present = declared.filter((f) => tracked.has(f.path));
    const base = readBase(rootDir, opts.base, present.map((f) => f.path));
    for (const f of present) {
      const gaps = notKnown(f);
      if (gaps.length === 0 || base.hasPath(f.path) || base.hasContent(f.path)) continue;
      add(f.path, "new-file-not-known", `it is new since ${opts.base}, and its ${gaps.join(", ")} ${gaps.length === 1 ? "is" : "are"} not known. Write where it came from, under which licence it may be used, and whether AI made it. Only files older than the manifest may say unknown.`);
    }
  }

  const shipped = doc.files.filter((f) => tracked.has(f.path) && !f.path.startsWith(sources + "/"));
  for (const p of unreferenced(rootDir, shipped, files, [manifestFile, `${opts.designDir}/compiled.json`])) {
    notes.push(`${p}: no tracked file of this app mentions its name. It may be unused, or its path may be built at run time.`);
  }
  const gaps = declared.filter((f) => notKnown(f).length > 0).length;
  if (gaps > 0) notes.push(`${count(gaps, "file has", "files have")} an origin, a licence or an AI mark that is not known.`);
  const unwritten = declared.filter((f) => f.used_for === UNKNOWN || f.alt === UNKNOWN).length;
  if (unwritten > 0) notes.push(`${count(unwritten, "file has", "files have")} no used_for or alt written yet.`);
  if (doc.title === UNKNOWN) notes.push(`the product has no title in ${manifestFile}.`);
  return { findings: findings.sort(byFile), notes, media: media.length, noApps: null };
}

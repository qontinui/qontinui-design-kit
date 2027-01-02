/** The media files of one app: what git tracks below its root, without the apps nested in it. */
import fs from "node:fs";
import path from "node:path";
import { requireDeleted, trackedFiles, type TrackedFile } from "./git.js";
import { leadsTo, onDisk, touches, type DirectoryLink } from "./links.js";
import { rowOf, isLottie } from "./recognise.js";

/** A `design/` with one of these makes its directory an app root. */
const DESIGN_FILES = ["language.dtcg.json", "assets.json", "compiled.json"];

/** The app roots nested below this one, each relative to it. */
export function nestedRootsIn(files: readonly string[], sources: string): string[] {
  const roots = new Set<string>();
  for (const p of files) {
    const m = /^(.+)\/design\/([^/]+)$/.exec(p);
    if (m && DESIGN_FILES.includes(m[2] as string)) roots.add(m[1] as string);
  }
  // The app's own design directory may lie deeper than its root. It makes no other app there.
  return [...roots].filter((n) => !sources.startsWith(n + "/")).sort();
}

export interface ScanFolders {
  /** The app's media root; null while the kind of app is not known. */
  mediaRoot: string | null;
  /** `design/sources`. */
  sources: string;
}

export interface AppFiles {
  /** Every tracked file of this app that is on disk, links to files included. */
  files: TrackedFile[];
  /** The ones that are media, by the closed list. */
  media: TrackedFile[];
  /** The app roots inside this one, whose files are not this app's. */
  nested: string[];
  /** App roots that would take the media root, or a part of it, out of this app. They are not honoured: their files stay this app's. */
  misplaced: string[];
  /** The links to a directory or to nothing, and the submodules: git lists no file behind them. */
  links: DirectoryLink[];
}

/** The nested app root a path belongs to, or null. */
export const nestedOwner = (p: string, nested: readonly string[]): string | null => nested.find((n) => p.startsWith(n + "/")) ?? null;

/**
 * Is a file at `p`, whose bytes are at `abs`, media? By its extension, except
 * for a `.json`: that is media only in one of the two `video/` folders, and
 * there only when it is an animation.
 */
export function mediaTest({ mediaRoot, sources }: ScanFolders): (p: string, abs: string) => boolean {
  const roots = [...(mediaRoot === null ? [] : [mediaRoot]), sources];
  return (p, abs) => {
    const row = rowOf(p);
    if (row === null) return false;
    if (row.only_inside === null) return true;
    return roots.some((r) => p.startsWith(`${r}/${row.only_inside}/`)) && leadsTo(abs) === "file" && isLottie(fs.readFileSync(abs));
  };
}

export function scanApp(rootDir: string, folders: ScanFolders): AppFiles {
  const all = trackedFiles(rootDir);
  const roots = nestedRootsIn(all.map((f) => f.path), folders.sources);
  const { mediaRoot } = folders;
  const misplaced = mediaRoot === null ? [] : roots.filter((n) => touches(n, mediaRoot));
  const nested = roots.filter((n) => !misplaced.includes(n));
  const isMedia = mediaTest(folders);

  const files: TrackedFile[] = [];
  const media: TrackedFile[] = [];
  const links: DirectoryLink[] = [];
  const missing: string[] = [];
  for (const f of all) {
    if (nestedOwner(f.path, nested) !== null) continue;
    if (f.kind === "submodule") {
      links.push({ path: f.path, kind: "submodule", resolves: true });
      continue;
    }
    const abs = path.join(rootDir, f.path);
    const st = onDisk(abs);
    if (st === null) missing.push(f.path);
    if (!(st?.isFile() || st?.isSymbolicLink())) continue;
    // A file that became a link is a link. A link that is a plain file on disk was written as text (core.symlinks=false): the text is its target.
    const kind = st.isSymbolicLink() ? "symlink" : f.kind;
    const at = kind === "symlink" && st.isFile() ? path.resolve(path.dirname(abs), fs.readFileSync(abs, "utf8")) : abs;
    const to = kind === "file" ? "file" : leadsTo(at);
    // `abs` too: a real file that replaced the link, not yet staged, is no link text.
    const counts = to !== "directory" && (isMedia(f.path, at) || isMedia(f.path, abs));
    if (to === "directory" || (to === "nothing" && !counts)) {
      links.push({ path: f.path, kind: "symlink", resolves: to === "directory" });
      continue;
    }
    files.push({ path: f.path, kind });
    if (counts) media.push({ path: f.path, kind });
  }
  // A tracked file that was deleted and not yet committed is on its way out. Any other missing one was not read.
  if (missing.length > 0) requireDeleted(rootDir, missing);
  return { files, media, nested, misplaced, links };
}

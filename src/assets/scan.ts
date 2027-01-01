/** The media files of one app: what git tracks below its root, without the apps nested in it. */
import fs from "node:fs";
import path from "node:path";
import { trackedFiles, type TrackedFile } from "./git.js";
import { rowOf, isLottie } from "./recognise.js";

/** A `design/` with one of these makes its directory an app root. */
const DESIGN_FILES = ["language.dtcg.json", "assets.json", "compiled.json"];

/** The app roots nested below this one, each relative to it. */
export function nestedAppRoots(files: readonly TrackedFile[]): string[] {
  const roots = new Set<string>();
  for (const { path: p } of files) {
    const m = /^(.+)\/design\/([^/]+)$/.exec(p);
    if (m && DESIGN_FILES.includes(m[2] as string)) roots.add(m[1] as string);
  }
  return [...roots].sort();
}

export interface AppFiles {
  /** Every tracked file of this app that is on disk. */
  files: TrackedFile[];
  /** The ones that are media, by the closed list. */
  media: TrackedFile[];
  nested: string[];
}

/** The nested app root a path belongs to, or null. */
export const nestedOwner = (p: string, nested: readonly string[]): string | null => nested.find((n) => p.startsWith(n + "/")) ?? null;

/**
 * Read the app's files. `videoFolders` are the two `video/` folders, the only
 * places where a `.json` can be media, and there only when it is an animation.
 */
export function scanApp(rootDir: string, videoFolders: readonly string[]): AppFiles {
  const all = trackedFiles(rootDir);
  const nested = nestedAppRoots(all);
  const files = all.filter((f) => nestedOwner(f.path, nested) === null && onDisk(rootDir, f));
  const media = files.filter((f) => {
    const row = rowOf(f.path);
    if (row === null) return false;
    if (row.only_inside === null) return true;
    return videoFolders.some((d) => f.path.startsWith(d + "/")) && isLottie(fs.readFileSync(path.join(rootDir, f.path)));
  });
  return { files, media, nested };
}

/** A tracked file that was deleted and not yet committed is on its way out; a link counts as present whatever it points at. */
function onDisk(rootDir: string, f: TrackedFile): boolean {
  try {
    const st = fs.lstatSync(path.join(rootDir, f.path));
    return st.isFile() || st.isSymbolicLink();
  } catch {
    return false;
  }
}

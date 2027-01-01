/**
 * Links and submodules. Git lists none of the files behind them, so whatever
 * they hold would ship without an entry. In the media root they are refused
 * outright; elsewhere only a link that leads to media is.
 */
import fs from "node:fs";
import path from "node:path";
import { listDeleted, listTracked, toplevelOf } from "./git.js";

export interface DirectoryLink {
  path: string;
  kind: "symlink" | "submodule";
  /** False for a link that points at nothing here. What it leads to on another machine is not known. */
  resolves: boolean;
}

/** Is `p` the directory `root`, below it, or above it? Then a link or an app at `p` decides what `root` holds. */
export const touches = (p: string, root: string): boolean => p === root || p.startsWith(root + "/") || root.startsWith(p + "/");

/**
 * Is `rel` a plain file below `rootDir`, reached without following a link? A
 * file behind a link may lie outside the repo, and a reader of the repo's tree
 * does not get it. False for a missing file too.
 */
export function isPlainFile(rootDir: string, rel: string): boolean {
  try {
    const abs = path.join(fs.realpathSync(rootDir), rel);
    return fs.lstatSync(abs).isFile() && fs.realpathSync(abs) === abs;
  } catch {
    return false;
  }
}

/** What is at a path, a link not followed; null when nothing is. */
export function onDisk(abs: string): fs.Stats | null {
  try {
    return fs.lstatSync(abs);
  } catch {
    return null;
  }
}

/** What a path leads to, links followed. */
export function leadsTo(abs: string): "file" | "directory" | "nothing" {
  try {
    const st = fs.statSync(abs);
    return st.isDirectory() ? "directory" : st.isFile() ? "file" : "nothing";
  } catch {
    return "nothing";
  }
}

/**
 * Does the directory `link` leads to hold media? `isMedia` gets the path a file
 * has through the link, and its place on disk. A directory of this repo is
 * judged by what git tracks there, so build output never counts; any other (out
 * of the repo, or in a submodule) by what is on disk. `unknown`: part of it
 * could not be read, and the rest holds none.
 */
export function mediaBehind(rootDir: string, link: string, isMedia: (path: string, abs: string) => boolean): "media" | "none" | "unknown" {
  const own = toplevelOf(rootDir);
  const seen = new Set<string>();
  let unread = false;

  const entries = (dir: string): { name: string; kind: "file" | "symlink" | "directory" }[] => {
    if (own !== null && toplevelOf(dir) === own) {
      const tracked = listTracked(dir);
      // `./`: this directory is itself a submodule that is not checked out.
      if (tracked.some((f) => f.path === "./")) throw new Error("not checked out");
      const deleted = listDeleted(dir);
      return tracked.filter((f) => !deleted.has(f.path)).map((f) => ({ name: f.path, kind: f.kind === "submodule" ? "directory" : f.kind }));
    }
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.name !== ".git")
      .map((e) => ({ name: e.name, kind: e.isSymbolicLink() ? "symlink" : e.isDirectory() ? "directory" : "file" }));
  };
  const holds = (dir: string, as: string): boolean => {
    let listed: ReturnType<typeof entries>;
    try {
      const real = fs.realpathSync(dir);
      if (seen.has(real)) return false;
      seen.add(real);
      listed = entries(real);
    } catch {
      unread = true;
      return false;
    }
    return listed.some(({ name, kind }) => {
      const abs = path.join(dir, name);
      if (onDisk(abs) === null) unread = true;
      const to = kind === "directory" ? kind : leadsTo(abs);
      if (to === "directory") return holds(abs, `${as}/${name}`);
      return to === "file" && isMedia(`${as}/${name}`, abs);
    });
  };
  return holds(path.join(rootDir, link), link) ? "media" : unread ? "unknown" : "none";
}

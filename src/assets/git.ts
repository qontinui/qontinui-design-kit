/**
 * What git knows about an app's files. Every failure here is UNKNOWN (the CLI
 * exits 3): a list that could not be read is not an empty one, and a base that
 * cannot be resolved has judged nothing.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gitEnv } from "../git-env.js";
import { oneLine } from "./findings.js";

function git(root: string, args: readonly string[]): string {
  return execFileSync("git", ["-C", root, ...args], { env: gitEnv(root), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 512 * 1024 * 1024 });
}

const why = (e: unknown): string => {
  const err = e as { stderr?: string | Buffer; message: string };
  return (err.stderr?.toString() || err.message).trim().split("\n")[0] as string;
};

export interface TrackedFile {
  /** Relative to the app root, with `/`. */
  path: string;
  kind: "file" | "symlink" | "submodule";
}

/** The top directory of the repo (or the submodule) that holds `dir`, its links resolved; null outside one. */
export function toplevelOf(dir: string): string | null {
  try {
    return fs.realpathSync(git(dir, ["rev-parse", "--show-toplevel"]).replace(/\n$/, ""));
  } catch {
    return null;
  }
}

const KINDS: Readonly<Record<string, TrackedFile["kind"]>> = { "120000": "symlink", "160000": "submodule" };

/** What git tracks at and below `dir`. Empty when it tracks nothing there. */
export function listTracked(dir: string): TrackedFile[] {
  const out = git(dir, ["ls-files", "--stage", "-z"]);
  const files = new Map<string, TrackedFile>();
  for (const row of out.split("\0")) {
    // `<mode> <object> <stage>\t<path>`; an unmerged file has up to three rows.
    const tab = row.indexOf("\t");
    if (tab < 0) continue;
    const p = row.slice(tab + 1);
    if (!files.has(p)) files.set(p, { path: p, kind: KINDS[row.slice(0, 6)] ?? "file" });
  }
  return [...files.values()];
}

/**
 * The tracked files at and below `dir` that were deleted from disk. A file that
 * is missing for another reason is not among them: a sparse checkout left it
 * out, its name is not UTF-8 and the path read from git is not its own, or its
 * folder cannot be opened, which git lists as deleted too.
 */
export function listDeleted(dir: string): Set<string> {
  return new Set(git(dir, ["ls-files", "--deleted", "-z"]).split("\0").filter((p) => isGone(path.join(dir, p))));
}

function isGone(abs: string): boolean {
  try {
    fs.lstatSync(abs);
    return false;
  } catch (e) {
    return ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "");
  }
}

/** The files git tracks at and below `root`, so build output never counts. */
export function trackedFiles(root: string): TrackedFile[] {
  let files: TrackedFile[];
  try {
    files = listTracked(root);
  } catch (e) {
    throw new Error(`unknown(no-file-list): git cannot list the files of ${root}: ${why(e)}. The list of media files comes from git; run this inside the repo.`);
  }
  if (files.length === 0) throw new Error(`unknown(no-file-list): git tracks no file in ${root}. Add the files with \`git add\` first; a check that read nothing has judged nothing.`);
  return files;
}

/** Each of `missing` is tracked and was not found on disk. That is fine for a deleted file; any other was never read, so it is UNKNOWN. */
export function requireDeleted(root: string, missing: readonly string[]): void {
  let deleted: Set<string>;
  try {
    deleted = listDeleted(root);
  } catch (e) {
    throw new Error(`unknown(file-not-read): git cannot list the deleted files of ${root}: ${why(e)}.`);
  }
  const unread = missing.filter((p) => !deleted.has(p));
  if (unread.length === 0) return;
  const files = unread.length === 1 ? `${unread[0]}. It` : `${unread[0]} and ${unread.length - 1} more. They`;
  throw new Error(
    oneLine(`unknown(file-not-read): git tracks ${files} cannot be read here, and nothing shows that someone deleted ${unread.length === 1 ? "it" : "them"}. A sparse checkout leaves files out: run \`git sparse-checkout disable\`. A folder may be closed to this user: change its permissions. A file whose name is not UTF-8 cannot be read: rename it.`),
  );
}

export interface BaseTree {
  /** Was this path (relative to the app root) in the base? */
  hasPath(path: string): boolean;
  /** Where the base had this content, under any name, relative to the app root; null for a place outside it. */
  placesOf(path: string): (string | null)[];
  /** Every file the base had below the app root. */
  files: string[];
  /** The text of one of them; null when the base did not have it. */
  textOf(path: string): string | null;
}

const BATCH = 200;

/**
 * The tree of `ref`, and the identity of each of `paths` in the working tree.
 * The whole repo is read, so a file that moved from another app is not new.
 * Git's own object ids are compared: they need no file contents from the base,
 * which a shallow or a blobless checkout may not hold. Only `textOf` needs one.
 */
export function readBase(root: string, ref: string, paths: readonly string[]): BaseTree {
  const cannot = (e: unknown): Error =>
    new Error(`unknown(base-not-resolved): --base ${ref} cannot be read: ${why(e)}. Nothing was compared. In a shallow checkout fetch it first: \`git fetch --no-tags --depth=1 origin <branch>\`.`);
  let prefix: string;
  let commit: string;
  const basePaths = new Set<string>();
  const places = new Map<string, string[]>();
  try {
    commit = git(root, ["rev-parse", "--verify", `${ref}^{commit}`]).trim();
    prefix = git(root, ["rev-parse", "--show-prefix"]).replace(/\n$/, "");
    for (const row of git(root, ["ls-tree", "-r", "-z", "--full-tree", commit]).split("\0")) {
      const m = /^\d+ blob ([0-9a-f]+)\t([\s\S]+)$/.exec(row);
      if (!m) continue;
      const [, id, at] = m as unknown as [string, string, string];
      const known = places.get(id);
      if (known) known.push(at);
      else places.set(id, [at]);
      basePaths.add(at);
    }
  } catch (e) {
    throw cannot(e);
  }
  const ids = new Map<string, string>();
  for (let i = 0; i < paths.length; i += BATCH) {
    const batch = paths.slice(i, i + BATCH);
    let out: string;
    try {
      out = git(root, ["hash-object", "--", ...batch]);
    } catch (e) {
      throw cannot(e);
    }
    out.trim().split("\n").forEach((id, k) => ids.set(batch[k] as string, id));
  }
  const inApp = (at: string): string | null => (at.startsWith(prefix) ? at.slice(prefix.length) : null);
  return {
    hasPath: (p) => basePaths.has(prefix + p),
    placesOf: (p) => (places.get(ids.get(p) ?? "") ?? []).map(inApp),
    files: [...basePaths].map(inApp).filter((p) => p !== null),
    textOf: (p) => {
      if (!basePaths.has(prefix + p)) return null;
      try {
        return git(root, ["cat-file", "blob", `${commit}:${prefix}${p}`]);
      } catch (e) {
        throw new Error(`unknown(base-not-resolved): ${p} of --base ${ref} cannot be read: ${why(e)}. Nothing was compared. A clone made with \`--filter\` gets such a file from its remote, so it must reach it.`);
      }
    },
  };
}

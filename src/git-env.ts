/**
 * The environment of a git child. In a hook git can set GIT_DIR, GIT_WORK_TREE
 * and GIT_PREFIX for the commit being made. A child that inherits them answers
 * for that repo and its top folder, whatever `-C` names.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PLACE = ["GIT_DIR", "GIT_WORK_TREE", "GIT_PREFIX", "GIT_INDEX_FILE"];

/** For a repo that is not the caller's: its index is its own too. */
export const otherRepoEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !PLACE.includes(k)));

/** Is the file `index` directly in the git directory of `dir`? Links are resolved: git spells the path as it was typed. */
function isIndexOf(dir: string, index: string, env: NodeJS.ProcessEnv): boolean {
  try {
    const gitDir = execFileSync("git", ["-C", dir, "rev-parse", "--absolute-git-dir"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).replace(/\n$/, "");
    return fs.realpathSync(path.dirname(index)) === fs.realpathSync(gitDir);
  } catch {
    return false;
  }
}

/**
 * For a question about the tree at `dir`. In a hook GIT_INDEX_FILE is the index
 * of the commit being made. It stays only when it is an index of this checkout:
 * a submodule has its own. A relative path is dropped, because it is nearly
 * always git's default, `.git/index`. An index that someone names by hand, in
 * another place or by a relative path, is therefore not read here; CI reads the
 * commit itself.
 */
export function gitEnv(dir: string): NodeJS.ProcessEnv {
  const env = otherRepoEnv();
  const index = process.env["GIT_INDEX_FILE"];
  return index !== undefined && path.isAbsolute(index) && isIndexOf(dir, index, env) ? { ...env, GIT_INDEX_FILE: index } : env;
}

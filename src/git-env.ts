/**
 * The environment of a git child. In a hook git can set GIT_DIR, GIT_WORK_TREE
 * and GIT_PREFIX for the commit being made. A child that inherits them answers
 * for that repo and its top folder, whatever `-C` names.
 */
import { execFileSync } from "node:child_process";

const PLACE = ["GIT_DIR", "GIT_WORK_TREE", "GIT_PREFIX", "GIT_INDEX_FILE"];

/** For a repo that is not the caller's: its index is its own too. */
export const otherRepoEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !PLACE.includes(k)));

/** The git directory of `dir`, or of the caller; null when git names none. */
function gitDir(env: NodeJS.ProcessEnv, dir?: string): string | null {
  try {
    return execFileSync("git", [...(dir === undefined ? [] : ["-C", dir]), "rev-parse", "--absolute-git-dir"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

/**
 * For a question about the tree at `dir`. In a hook GIT_INDEX_FILE is the index
 * of the commit being made, so it stays when `dir` is in that checkout, and
 * only then: a submodule has an index of its own.
 */
export function gitEnv(dir: string): NodeJS.ProcessEnv {
  const env = otherRepoEnv();
  const index = process.env["GIT_INDEX_FILE"];
  if (index === undefined) return env;
  const caller = gitDir(process.env);
  return caller !== null && caller === gitDir(env, dir) ? { ...env, GIT_INDEX_FILE: index } : env;
}

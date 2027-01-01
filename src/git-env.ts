/**
 * The environment of a git child. In a hook git sets GIT_DIR, GIT_WORK_TREE and
 * GIT_PREFIX for the commit being made. A child that inherits them answers for
 * that repo and its top folder, whatever `-C` names.
 */
function without(names: readonly string[]): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !names.includes(k)));
}

const PLACE = ["GIT_DIR", "GIT_WORK_TREE", "GIT_PREFIX"];

/** For a question about the app's own tree. GIT_INDEX_FILE stays: in a hook it is the index of the commit being made. */
export const gitEnv = (): NodeJS.ProcessEnv => without(PLACE);

/** For a repo that is not the caller's: its index is its own too. */
export const otherRepoEnv = (): NodeJS.ProcessEnv => without([...PLACE, "GIT_INDEX_FILE"]);

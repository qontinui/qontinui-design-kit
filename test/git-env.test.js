// A git hook runs its commands with GIT_DIR, GIT_INDEX_FILE and GIT_PREFIX set. design-kit must still answer for the app it was given.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gitEnv, otherRepoEnv } from "../dist/git-env.js";
import { bytesFor, findingsOf, git, withApp } from "./app.js";

/** Run `fn` with `vars` set, as git sets them for a hook. */
async function withEnv(vars, fn) {
  Object.assign(process.env, vars);
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(vars)) delete process.env[k];
  }
}

/** An app in `apps/web` of a linked worktree, and what git sets for a hook of a commit there. */
async function withLinked(fn) {
  await withApp({ root: "apps/web" }, async (app) => {
    const tree = `${app.repo}-linked`;
    git(app.repo, "worktree", "add", "-q", tree, "-b", "linked");
    try {
      const gitDir = git(tree, "rev-parse", "--absolute-git-dir").trim();
      const linked = path.join(tree, "apps/web");
      const { main } = await import("../dist/cli.js");
      const run = async (...argv) => {
        const lines = [];
        const code = await main([...argv, "--root", linked], (s) => lines.push(...s.split("\n")));
        return { code, lines, text: lines.join("\n") };
      };
      await fn({ tree, linked, run, hook: { GIT_DIR: gitDir, GIT_INDEX_FILE: path.join(gitDir, "index"), GIT_PREFIX: "apps/web/" } });
    } finally {
      fs.rmSync(tree, { recursive: true, force: true });
    }
  });
}

const undeclared = [{ file: "public/n.png", rule: "undeclared-file" }];
const found = (r) => findingsOf(r).map(({ file, rule }) => ({ file, rule }));

test("in a hook of a linked worktree, check lists the files of the app, by the index of the commit being made", async () => {
  await withLinked(async ({ tree, linked, run, hook }) => {
    fs.mkdirSync(path.join(linked, "public"));
    fs.writeFileSync(path.join(linked, "public/n.png"), bytesFor("n.png"));
    git(tree, "add", "-A");
    const r = await withEnv(hook, () => run("assets", "check", "--base", "HEAD"));
    assert.equal(r.code, 1, r.text);
    assert.deepEqual(found(r), undeclared);

    // `git commit <path>` builds an index of its own, and only the variable names it.
    const next = path.join(hook.GIT_DIR, "next-index");
    fs.copyFileSync(hook.GIT_INDEX_FILE, next);
    git(tree, "reset", "-q");
    assert.equal((await run("assets", "check")).code, 0, "the worktree's own index does not hold the picture");
    assert.deepEqual(found(await withEnv({ ...hook, GIT_INDEX_FILE: next }, () => run("assets", "check"))), undeclared);
  });
});

test("a GIT_WORK_TREE of another checkout does not move the app", async () => {
  await withLinked(async ({ tree, linked, run }) => {
    fs.writeFileSync(path.join(linked, "n.png"), bytesFor("n.png"));
    git(tree, "add", "-A");
    const r = await withEnv({ GIT_WORK_TREE: os.tmpdir() }, () => run("assets", "check"));
    assert.deepEqual(found(r), [{ file: "n.png", rule: "undeclared-file" }], r.text);
  });
});

test("in the same hook, diff --base reads the app's own budgets", async () => {
  await withLinked(async ({ tree, run, hook }) => {
    assert.equal((await run("compile")).code, 0);
    git(tree, "add", "-A");
    git(tree, "commit", "-q", "-m", "compiled");
    const outside = await run("diff", "--base", "HEAD");
    assert.equal(outside.code, 0, outside.text);
    assert.deepEqual(await withEnv(hook, () => run("diff", "--base", "HEAD")), outside);
  });
});

test("a git child keeps every variable but the ones that name another repo", () =>
  withEnv({ GIT_DIR: "a", GIT_WORK_TREE: "b", GIT_PREFIX: "c", GIT_INDEX_FILE: "d", GIT_TERMINAL_PROMPT: "0" }, () => {
    const names = (env) => ["GIT_DIR", "GIT_WORK_TREE", "GIT_PREFIX", "GIT_INDEX_FILE", "GIT_TERMINAL_PROMPT", "PATH"].filter((k) => k in env);
    assert.deepEqual(names(gitEnv()), ["GIT_INDEX_FILE", "GIT_TERMINAL_PROMPT", "PATH"]);
    assert.deepEqual(names(otherRepoEnv()), ["GIT_TERMINAL_PROMPT", "PATH"]);
  }));

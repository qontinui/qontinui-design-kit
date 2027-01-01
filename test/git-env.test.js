// A git hook runs its commands with GIT_DIR, GIT_INDEX_FILE and GIT_PREFIX set. design-kit must still answer for the app it was given.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTokenPackage } from "../dist/adapters/design-tokens.js";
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

    // In a checkout reached through a linked folder git spells the path as it was typed.
    const typed = `${tree}-typed`;
    fs.symlinkSync(hook.GIT_DIR, typed);
    try {
      assert.deepEqual(found(await withEnv({ ...hook, GIT_INDEX_FILE: path.join(typed, "next-index") }, () => run("assets", "check"))), undeclared);
    } finally {
      fs.rmSync(typed);
    }
  });
});

test("in a hook of a superproject, an app in a submodule is listed by its own index", async () => {
  await withApp({ files: { "n.png": null } }, async (site) => {
    await withApp({ files: { "README.md": "x" } }, async (app) => {
      git(app.repo, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", site.repo, "site");
      const gitDir = path.join(app.repo, ".git");
      const { main } = await import("../dist/cli.js");
      const check = async () => {
        const lines = [];
        const code = await main(["assets", "check", "--root", path.join(app.repo, "site")], (s) => lines.push(...s.split("\n")));
        return { code, lines };
      };
      const index = { GIT_INDEX_FILE: path.join(gitDir, "index"), GIT_PREFIX: "" };
      const from = process.cwd();
      // `cd site && design-kit assets check`: in the main checkout git sets no GIT_DIR, and the folder is the submodule's.
      process.chdir(path.join(app.repo, "site"));
      try {
        for (const hook of [{ GIT_DIR: gitDir, ...index }, index]) {
          const r = await withEnv(hook, check);
          assert.equal(r.code, 1, r.lines.join("\n"));
          assert.deepEqual(found(r), [{ file: "n.png", rule: "undeclared-file" }]);
        }
      } finally {
        process.chdir(from);
      }
    });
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

// A relative GIT_INDEX_FILE is git's default, `.git/index`, which a child finds by itself.
test("a git child gets no variable that may name another repo, and every other one", () =>
  withEnv({ GIT_DIR: "a", GIT_WORK_TREE: "b", GIT_PREFIX: "c", GIT_INDEX_FILE: ".git/index", GIT_TERMINAL_PROMPT: "0" }, () => {
    const names = (env) => ["GIT_DIR", "GIT_WORK_TREE", "GIT_PREFIX", "GIT_INDEX_FILE", "GIT_TERMINAL_PROMPT", "PATH"].filter((k) => k in env);
    assert.deepEqual(names(gitEnv(process.cwd())), ["GIT_TERMINAL_PROMPT", "PATH"]);
    assert.deepEqual(names(otherRepoEnv()), ["GIT_TERMINAL_PROMPT", "PATH"]);
  }));

test("a token package built in a hook leaves the caller's checkout and index alone", async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dk-tokens-")));
  const repo = (name, files) => {
    const at = path.join(dir, name);
    for (const [rel, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(at, rel)), { recursive: true });
      fs.writeFileSync(path.join(at, rel), content);
    }
    git(at, "init", "-q", "-b", "main");
    git(at, "add", "-A");
    git(at, "commit", "-q", "-m", "base");
    // The same tag in both: in the caller's repo it is a ref git would check out.
    git(at, "tag", "v1");
    return at;
  };
  const pkg = { name: "@qontinui/design-tokens", version: "9.9.9" };
  const tokens = repo("tokens", {
    "package.json": JSON.stringify({ ...pkg, type: "module", scripts: { build: "node build.mjs" } }),
    "package-lock.json": JSON.stringify({ ...pkg, lockfileVersion: 3, requires: true, packages: { "": pkg } }),
    "build.mjs": 'import fs from "node:fs"; fs.mkdirSync("dist"); fs.writeFileSync("dist/index.js", "export const a = 1;");',
  });
  const caller = repo("caller", { "mine.txt": "mine" });
  const index = path.join(caller, ".git/index");
  const before = fs.readFileSync(index);
  try {
    const built = await withEnv({ GIT_DIR: path.join(caller, ".git"), GIT_INDEX_FILE: index, GIT_PREFIX: "" }, () =>
      loadTokenPackage({ package: pkg.name, ref: "v1", groups: null }, { rootDir: caller, tokensRepo: tokens, cacheDir: path.join(dir, "cache") }),
    );
    assert.equal(built.sha, git(tokens, "rev-parse", "HEAD").trim());
    assert.equal(git(caller, "symbolic-ref", "HEAD").trim(), "refs/heads/main");
    assert.ok(before.equals(fs.readFileSync(index)), "the caller's index is byte for byte the same");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

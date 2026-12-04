// Budgets keyed by register and role, with floors (plan
// 2026-11-21-design-kit-compiler-gaps-and-the-unrequired-design-guide-check,
// Phase 12). Every expectation is a literal; each rule has a case that
// breaks it.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { effectiveBudgets, parseBudgetKey, parseSource, SourceError } from "../dist/index.js";
import { main } from "../dist/cli.js";
import { compileJson, exampleJson } from "./kit-helpers.js";

const leaf = (value, ext = {}) => ({ $type: "number", $value: value, $extensions: { qontinui: { source: "authored(t-1)", ...ext } } });
const budgetsOf = (c) => JSON.parse(c.outputs["design-budgets.json"]).budgets;
const pick = (entries, check) => entries.find((e) => e.check === check);

// ---------------------------------------------------------------- the key grammar

test("a budget path reads as family, register, role and measure; an unkeyed row holds for every register and role", () => {
  assert.deepEqual(parseBudgetKey("budgets.density.max_interactive_per_viewport"), {
    family: "density",
    register: "*",
    role: "*",
    measure: "max_interactive_per_viewport",
  });
  assert.deepEqual(parseBudgetKey("budgets.density.operate.min_records_visible"), {
    family: "density",
    register: "operate",
    role: "*",
    measure: "min_records_visible",
  });
  assert.deepEqual(parseBudgetKey("budgets.density.operate.dev-ops.min_records_visible"), {
    family: "density",
    register: "operate",
    role: "dev-ops",
    measure: "min_records_visible",
  });
});

test("the source refuses a segment that is not a register, a role id that is malformed, and a third key", () => {
  const refuse = (budgets, needle) =>
    assert.throws(
      () => parseSource({ budgets }),
      (e) => e instanceof SourceError && e.message.includes(needle),
      needle,
    );
  refuse({ density: { operations: { min_records_visible: leaf(15) } } }, '"operations" is not a register; the segment after the family is one of operate, read, persuade, experience');
  refuse({ density: { operate: { "Dev Ops": { min_records_visible: leaf(15) } } } }, '"Dev Ops" is not a role id');
  refuse({ density: { operate: { a: { b: { min_records_visible: leaf(15) } } } } }, "at most a register and a role");
  refuse({ min_records_visible: leaf(15) }, "a budget sits in a family");
  // The compiler reads budgets.shell.max_pinned_share itself (conditions.css); a keyed one would never apply.
  refuse({ shell: { operate: { max_pinned_share: leaf(0.2) } } }, "the shell family is read by the compiler itself at its unkeyed path");
});

test("an override that bounds the other way is refused: a floor cannot become a ceiling for one register", () => {
  assert.throws(
    () =>
      parseSource({
        budgets: {
          density: {
            min_records_visible: leaf(10),
            operate: { min_records_visible: leaf(15, { bound: "max" }) },
          },
        },
      }),
    (e) =>
      e instanceof SourceError &&
      e.message.includes("budgets.density.min_records_visible: its keyed rows disagree on the bound") &&
      e.message.includes("budgets.density.operate.min_records_visible is max"),
  );
});

test("viewport is a budget's, written <width>x<height>; anything else is refused", () => {
  const src = parseSource({ budgets: { density: { operate: { min_records_visible: leaf(15, { viewport: "1920x1080" }) } } } });
  assert.deepEqual(src.leaves[0].viewport, { width: 1920, height: 1080 });
  assert.throws(() => parseSource({ budgets: { density: { operate: { min_records_visible: leaf(15, { viewport: "1920*1080" }) } } } }), (e) =>
    e.message.includes('viewport "1920*1080" is not "<width>x<height>"'),
  );
  assert.throws(() => parseSource({ budgets: { density: { operate: { min_records_visible: leaf(15, { viewport: "0x1080" }) } } } }), (e) =>
    e.message.includes("is not \"<width>x<height>\""),
  );
  assert.throws(() => parseSource({ thresholds: { contrast: { min_lightness_delta: leaf(0.4, { viewport: "1920x1080" }) } } }), (e) =>
    e.message.includes("viewport is carried only by a budget"),
  );
});

// ---------------------------------------------------------------- design-budgets.json

test("the example's operate floor compiles with bound min, its key, its viewport and stage draft", async () => {
  const c = await compileJson(exampleJson(), "floor");
  try {
    const b = budgetsOf(c);
    assert.deepEqual(pick(b, "budgets.density.operate.min_records_visible"), {
      check: "budgets.density.operate.min_records_visible",
      value: 15,
      bound: "min",
      source: "draft",
      source_detail: "authored(design-kit-example-source)",
      // The viewport is part of the check:
      // printf 'budgets.density.operate.min_records_visible\n{"value":15,"viewport":{"width":1920,"height":1080}}' | sha256sum | cut -c1-16
      check_version: "e92b79e07e8f7278",
      stage: "draft",
      family: "density",
      measure: "min_records_visible",
      register: "operate",
      role: "*",
      viewport: { width: 1920, height: 1080 },
    });
    const unkeyed = pick(b, "budgets.density.max_interactive_per_viewport");
    assert.equal(unkeyed.register, "*");
    assert.equal(unkeyed.role, "*");
    const craft = pick(b, "craft.line-height.min");
    assert.deepEqual([craft.family, craft.measure, craft.register, craft.role], ["craft", "line-height.min", "*", "*"]);
  } finally {
    c.cleanup();
  }
});

test("a floor whose value is unknown compiles undeclared with its reason, never 0", async () => {
  const j = exampleJson();
  j.budgets.density.read = {
    min_records_visible: { $type: "number", $extensions: { qontinui: { source: "undeclared", reason: "no read-register guide states a floor" } } },
  };
  const c = await compileJson(j, "floor-undeclared");
  try {
    const e = pick(budgetsOf(c), "budgets.density.read.min_records_visible");
    assert.equal(e.value, null);
    assert.notEqual(e.value, 0);
    assert.equal(e.source, "undeclared");
    assert.equal(e.stage, "undeclared");
    assert.equal(e.check_version, null);
    assert.equal(e.reason, "no read-register guide states a floor");
  } finally {
    c.cleanup();
  }
});

// ---------------------------------------------------------------- resolving rows for a screen

test("effectiveBudgets picks the role's row over the register's over the * row, and never another register's or role's", async () => {
  const j = exampleJson();
  j.budgets.density.min_records_visible = leaf(5);
  j.budgets.density.operate.reviewer = { min_records_visible: leaf(25) };
  j.budgets.density.read = { max_interactive_per_viewport: leaf(8) };
  const c = await compileJson(j, "resolve");
  try {
    const b = budgetsOf(c);
    const view = (register, role) =>
      Object.fromEntries(
        effectiveBudgets(b, register, role)
          .filter((e) => e.family === "density")
          .map((e) => [e.measure, [e.check, e.value]]),
      );
    // operate, a role with its own row: the role's floor.
    assert.deepEqual(view("operate", "reviewer"), {
      max_interactive_per_viewport: ["budgets.density.max_interactive_per_viewport", 24],
      min_records_visible: ["budgets.density.operate.reviewer.min_records_visible", 25],
    });
    // operate, any other role: the register's floor; the reviewer's row does not apply.
    assert.deepEqual(view("operate", "buyer"), {
      max_interactive_per_viewport: ["budgets.density.max_interactive_per_viewport", 24],
      min_records_visible: ["budgets.density.operate.min_records_visible", 15],
    });
    // operate, no role: the rows that hold for every role of the register.
    assert.deepEqual(view("operate"), view("operate", "buyer"));
    // read: its own ceiling, and the * floor; no operate row leaks in.
    assert.deepEqual(view("read", "reviewer"), {
      max_interactive_per_viewport: ["budgets.density.read.max_interactive_per_viewport", 8],
      min_records_visible: ["budgets.density.min_records_visible", 5],
    });
    // persuade: only the * rows.
    assert.deepEqual(view("persuade", "reviewer"), {
      max_interactive_per_viewport: ["budgets.density.max_interactive_per_viewport", 24],
      min_records_visible: ["budgets.density.min_records_visible", 5],
    });
    // The craft bands hold for every register.
    assert.ok(effectiveBudgets(b, "experience").some((e) => e.check === "craft.line-height.min"));
    // A misspelt register is refused, not answered with the * rows.
    assert.throws(() => effectiveBudgets(b, "operations"), /"operations" is not a register/);
    // A malformed role is refused too, not answered with the register's rows.
    assert.throws(() => effectiveBudgets(b, "operate", "Reviewer"), /"Reviewer" is not a role id/);
  } finally {
    c.cleanup();
  }
});

// ---------------------------------------------------------------- diff --base

function git(dir, ...args) {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

async function diffLines(mutate, start = exampleJson()) {
  const c = await compileJson(start, "floor-diff");
  const lines = [];
  const cli = (...a) => main([...a, "--root", c.dir], (s) => lines.push(s));
  const saved = process.env.GITHUB_STEP_SUMMARY;
  delete process.env.GITHUB_STEP_SUMMARY;
  try {
    assert.equal(await cli("compile"), 0);
    git(c.dir, "init", "-q");
    git(c.dir, "add", "-A");
    git(c.dir, "commit", "-q", "-m", "base");
    const j = JSON.parse(fs.readFileSync(c.sourcePath, "utf8"));
    mutate(j);
    fs.writeFileSync(c.sourcePath, JSON.stringify(j, null, 2));
    lines.length = 0;
    const code = await cli("diff", "--base", "HEAD");
    return { code, lines: [...lines] };
  } finally {
    if (saved !== undefined) process.env.GITHUB_STEP_SUMMARY = saved;
    c.cleanup();
  }
}

test("diff --base reports a lowered register floor as LOOSENED and a raised one as nothing, exit 0 both ways", async () => {
  const lowered = await diffLines((j) => (j.budgets.density.operate.min_records_visible.$value = 10));
  assert.equal(lowered.code, 0);
  assert.deepEqual(lowered.lines, ["LOOSENED budgets.density.operate.min_records_visible 15 -> 10"]);
  const raised = await diffLines((j) => (j.budgets.density.operate.min_records_visible.$value = 20));
  assert.equal(raised.code, 0);
  assert.deepEqual(raised.lines, ["design-kit: no loosened budget or threshold"]);
  const withdrawn = await diffLines((j) => delete j.budgets.density.operate);
  assert.deepEqual(withdrawn.lines, ["LOOSENED budgets.density.operate.min_records_visible 15 -> removed"]);
});

test("diff --base reports a NEW override looser than the row it overrides, and not a stricter one", async () => {
  // Role override below the register's floor of 15.
  const role = await diffLines((j) => (j.budgets.density.operate.reviewer = { min_records_visible: leaf(2, { viewport: "1920x1080" }) }));
  assert.equal(role.code, 0);
  assert.deepEqual(role.lines, [
    "LOOSENED budgets.density.operate.reviewer.min_records_visible 15 -> 2 (new override of budgets.density.operate.min_records_visible)",
  ]);
  // Register override above the * ceiling of 24.
  const reg = await diffLines((j) => (j.budgets.density.read = { max_interactive_per_viewport: leaf(500) }));
  assert.deepEqual(reg.lines, [
    "LOOSENED budgets.density.read.max_interactive_per_viewport 24 -> 500 (new override of budgets.density.max_interactive_per_viewport)",
  ]);
  // An undeclared override withdraws the screen's floor.
  const withdrawn = await diffLines(
    (j) => (j.budgets.density.operate.reviewer = { min_records_visible: { $type: "number", $extensions: { qontinui: { source: "undeclared" } } } }),
  );
  assert.deepEqual(withdrawn.lines, [
    "LOOSENED budgets.density.operate.reviewer.min_records_visible 15 -> undeclared (new override of budgets.density.operate.min_records_visible)",
  ]);
  // An override at another viewport than its parent is listed, not claimed either way.
  const cross = await diffLines((j) => (j.budgets.density.operate.reviewer = { min_records_visible: leaf(10, { viewport: "1280x720" }) }));
  assert.deepEqual(cross.lines, [
    "MOVED budgets.density.operate.reviewer.min_records_visible 15 at 1920x1080 -> 10 at 1280x720 (new override of budgets.density.operate.min_records_visible; viewport differs from it)",
  ]);
  // A stricter override loosens nothing.
  const strict = await diffLines((j) => (j.budgets.density.operate.reviewer = { min_records_visible: leaf(30, { viewport: "1920x1080" }) }));
  assert.deepEqual(strict.lines, ["design-kit: no loosened budget or threshold"]);
  // An override that states no viewport is measured where its parent is (it inherits 1920x1080), so it compares.
  const bare = await diffLines((j) => (j.budgets.density.operate.reviewer = { min_records_visible: leaf(2) }));
  assert.deepEqual(bare.lines, [
    "LOOSENED budgets.density.operate.reviewer.min_records_visible 15 -> 2 (new override of budgets.density.operate.min_records_visible)",
  ]);
});

test("a floor moved to another viewport changes its check_version and diff lists it MOVED", async () => {
  const j = exampleJson();
  j.budgets.density.operate.min_records_visible.$extensions.qontinui.viewport = "3840x2160";
  const c = await compileJson(j, "viewport-version");
  try {
    // printf 'budgets.density.operate.min_records_visible\n{"value":15,"viewport":{"width":3840,"height":2160}}' | sha256sum | cut -c1-16
    assert.equal(pick(budgetsOf(c), "budgets.density.operate.min_records_visible").check_version, "3d4639694482d4a6");
  } finally {
    c.cleanup();
  }
  const moved = await diffLines((x) => (x.budgets.density.operate.min_records_visible.$extensions.qontinui.viewport = "3840x2160"));
  assert.equal(moved.code, 0);
  assert.deepEqual(moved.lines, ["MOVED budgets.density.operate.min_records_visible 15 at 1920x1080 -> 15 at 3840x2160 (viewport changed)"]);
  // A value change that reads stricter does not hide the viewport move.
  const both = await diffLines((x) => {
    x.budgets.density.operate.min_records_visible.$value = 16;
    x.budgets.density.operate.min_records_visible.$extensions.qontinui.viewport = "3840x2160";
  });
  assert.deepEqual(both.lines, ["MOVED budgets.density.operate.min_records_visible 15 at 1920x1080 -> 16 at 3840x2160 (viewport changed)"]);
});

test("a keyed row with no viewport inherits its parent's, into check_version and into effectiveBudgets", async () => {
  const j = exampleJson();
  j.budgets.density.operate.reviewer = { min_records_visible: leaf(20) };
  const c = await compileJson(j, "inherit");
  try {
    const b = budgetsOf(c);
    const r = pick(b, "budgets.density.operate.reviewer.min_records_visible");
    assert.deepEqual(r.viewport, { width: 1920, height: 1080 });
    assert.equal(r.viewport_from, "budgets.density.operate.min_records_visible");
    // printf 'budgets.density.operate.reviewer.min_records_visible\n{"value":20,"viewport":{"width":1920,"height":1080}}' | sha256sum | cut -c1-16
    assert.equal(r.check_version, "7478c80cfea9e21c");
    const resolved = effectiveBudgets(b, "operate", "reviewer").find((e) => e.measure === "min_records_visible");
    assert.deepEqual([resolved.check, resolved.viewport], [r.check, { width: 1920, height: 1080 }]);
    // The unkeyed ceiling has no viewport and inherits none: its hash is the value-only one.
    const top = pick(b, "budgets.density.max_interactive_per_viewport");
    assert.equal(top.viewport, undefined);
    assert.equal(top.check_version, "b27242763d4a274b");
  } finally {
    c.cleanup();
  }
});

test("inheritance reaches two levels: a role row under a register row with no viewport takes the * row's", async () => {
  const j = exampleJson();
  j.budgets.density.min_x = leaf(10, { viewport: "1920x1080" });
  j.budgets.density.operate.min_x = leaf(12);
  j.budgets.density.operate.reviewer = { min_x: leaf(14) };
  const c = await compileJson(j, "inherit2");
  try {
    const b = budgetsOf(c);
    for (const check of ["budgets.density.operate.min_x", "budgets.density.operate.reviewer.min_x"]) {
      const r = pick(b, check);
      assert.deepEqual(r.viewport, { width: 1920, height: 1080 }, check);
      assert.equal(r.viewport_from, "budgets.density.min_x", check);
    }
  } finally {
    c.cleanup();
  }
});

test("a parent's viewport move lists each inheriting row with where its viewport came from", async () => {
  const start = exampleJson();
  start.budgets.density.operate.reviewer = { min_records_visible: leaf(20) };
  const moved = await diffLines((x) => (x.budgets.density.operate.min_records_visible.$extensions.qontinui.viewport = "3840x2160"), start);
  assert.deepEqual(moved.lines, [
    "MOVED budgets.density.operate.min_records_visible 15 at 1920x1080 -> 15 at 3840x2160 (viewport changed)",
    "MOVED budgets.density.operate.reviewer.min_records_visible 20 at 1920x1080 -> 20 at 3840x2160 (viewport changed; inherited from budgets.density.operate.min_records_visible)",
  ]);
});

test("a viewport added or dropped beside a permissive value move is LOOSENED, not hidden as MOVED", async () => {
  const dropped = await diffLines((j) => {
    j.budgets.density.operate.min_records_visible.$value = 2;
    delete j.budgets.density.operate.min_records_visible.$extensions.qontinui.viewport;
  });
  assert.deepEqual(dropped.lines, ["LOOSENED budgets.density.operate.min_records_visible 15 at 1920x1080 -> 2 at no viewport (viewport changed)"]);
  const added = await diffLines((j) => {
    j.budgets.density.max_interactive_per_viewport.$value = 500;
    j.budgets.density.max_interactive_per_viewport.$extensions.qontinui.viewport = "1920x1080";
  });
  assert.deepEqual(added.lines, ["LOOSENED budgets.density.max_interactive_per_viewport 24 at no viewport -> 500 at 1920x1080 (viewport changed)"]);
  // Stricter with a one-sided change: listed, not claimed.
  const stricter = await diffLines((j) => delete j.budgets.density.operate.min_records_visible.$extensions.qontinui.viewport);
  assert.deepEqual(stricter.lines, ["MOVED budgets.density.operate.min_records_visible 15 at 1920x1080 -> 15 at no viewport (viewport changed)"]);
});

test("the example source on disk carries the floor (the file the tests and consumers copy from)", () => {
  const j = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "design", "language.dtcg.json"), "utf8"));
  assert.equal(j.budgets.density.operate.min_records_visible.$value, 15);
});

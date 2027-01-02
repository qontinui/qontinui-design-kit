// Phase 5: states as data, the kit slice, the specimen and the state check.
// Literals only; each check has a seeded violation that reddens it. The state
// check drives the PUBLISHED exec door and needs Chromium (see needDoor).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ALL, COMPONENTS, compileSource, computedLength, defineComponent, kitCss, kitTokenContract, STATES } from "../dist/index.js";
import { renderRules } from "../dist/kit/style.js";
import { shellEntry } from "./fixtures/shell/styles.js";
import { cellsOf } from "../dist/specimen/cells.js";
import { checkStates } from "../dist/specimen/check-states.js";
import { validateGuide } from "../dist/validate/guide.js";
import { main } from "../dist/cli.js";
import http from "node:http";
import { serveDir } from "../dist/door/inject.js";
import { ROOT } from "./helpers.js";
import { EXAMPLE_SOURCE, compileJson, exampleJson, needDoor, tmpDir, writeSpecimen } from "./kit-helpers.js";

// ---------------------------------------------------------------- states as data

test("defineComponent stores states as data from the closed list and refuses anything else", () => {
  assert.deepEqual([...STATES], ["default", "hover", "focus-visible", "active", "disabled", "loading", "error", "selected"]);
  const ok = defineComponent({ name: "Chip", props: { variant: ["a", "b"] }, states: ["default", "hover"] });
  assert.deepEqual([...ok.states], ["default", "hover"]);
  assert.deepEqual(ok.props, { variant: ["a", "b"] });
  assert.throws(() => defineComponent({ name: "Chip", props: {}, states: ["default", "pressed"] }), /state "pressed" is not in the closed list default \| hover/);
  assert.throws(() => defineComponent({ name: "Chip", props: {}, states: ["hover"] }), /states must include "default"/);
  assert.throws(() => defineComponent({ name: "Chip", props: {}, states: ["default", "default"] }), /state default is listed twice/);
  assert.throws(() => defineComponent({ name: "Chip", props: {}, states: [] }), /states is empty/);
  assert.throws(() => defineComponent({ name: "chip", props: {}, states: ["default"] }), /must be PascalCase/);
  assert.throws(() => defineComponent({ name: "Chip", props: { variant: [] }, states: ["default"] }), /variant axis variant has no values/);
});

test("the slice is eight components and two patterns, with the states of the plan", () => {
  assert.equal(COMPONENTS.length, 8);
  assert.deepEqual(COMPONENTS.map((e) => e.def.name), ["Button", "TextInput", "Select", "Checkbox", "Switch", "Tabs", "Dialog", "DataTable"]);
  assert.deepEqual(ALL.map((e) => e.def.name).slice(8), ["RecordListPage", "AppShell"]);
  assert.deepEqual([...COMPONENTS[0].def.states], ["default", "hover", "focus-visible", "active", "disabled", "loading"]);
  assert.deepEqual(COMPONENTS[0].def.props, { variant: ["primary", "secondary", "quiet"] });
  // Every interactive control renders disabled visibly different from enabled: its disabled state is in its data.
  for (const name of ["Button", "TextInput", "Select", "Checkbox", "Switch", "Tabs", "Dialog"]) {
    assert.ok(COMPONENTS.find((e) => e.def.name === name).def.states.includes("disabled"), `${name} lists disabled`);
  }
});

// ---------------------------------------------------------------- no skin

const NAMED = /\b(?:red|green|blue|white|black|gray|grey|orange|yellow|purple|pink|silver|navy|teal|maroon)\b/i;
const LITERAL = /#[0-9a-f]{3,8}\b|\b\d*\.?\d+(?:px|rem|em|vh|vw|ms|s)\b|\b(?:rgb|hsl|hsla|rgba|oklch|oklab|lab|lch)\(/i;

/** Declarations of a stylesheet that carry a literal colour or length (the state list property is data, not skin). */
function skinLiterals(css) {
  const out = [];
  for (const m of css.matchAll(/([a-z-]+):\s*([^;]+);/g)) {
    if (m[1] === "--dk-kit-states") continue;
    if (LITERAL.test(m[2]) || NAMED.test(m[2])) out.push(`${m[1]}: ${m[2]}`);
  }
  return out;
}

test("the kit ships no skin: no declaration carries a literal colour or length", () => {
  const css = kitCss();
  assert.ok(css.includes("var(--dk-color-role-accent)"));
  assert.deepEqual(skinLiterals(css), []);
  // Seeded violation: the same check reddens a stylesheet with literals.
  assert.deepEqual(skinLiterals("a { color: #fff; padding: 12px; background-color: red; border: 1px solid rgb(0, 0, 0); }"), [
    "color: #fff",
    "padding: 12px",
    "background-color: red",
    "border: 1px solid rgb(0, 0, 0)",
  ]);
});

// conditions.css: a literal length may appear only in an @media prelude, and
// equal the source's value; no declaration carries one. The one admitted
// extent is the viewport bound 100dvh (structure, not skin; plan D5), as a
// whole token and only in a height or max-height declaration. The
// literal pattern is wider than LITERAL above: it also reads the viewport
// units (dvh, svh, lvh, vmin, vmax), ch, ex and percentages.
const ADMITTED_EXTENT = /(?<![\d.])100dvh\b/g;
const ADMITTED_IN = new Set(["height", "max-height"]);
const STRICT_LITERAL = /#[0-9a-f]{3,8}\b|(?<![\w-])\d*\.?\d+(?:px|rem|em|ex|ch|dvh|svh|lvh|vh|vw|vmin|vmax|cm|mm|in|pt|pc|ms|s)\b|(?<![\w-])\d*\.?\d+%|\b(?:rgb|hsl|hsla|rgba|oklch|oklab|lab|lch)\(/i;

/** { preludes, skin }: each @media prelude, and every declaration carrying a literal colour or length. */
function conditionLiterals(css) {
  const preludes = [...css.matchAll(/@media ([^{]+)\{/g)].map((m) => m[1].trim());
  const body = css.replace(/@media [^{]+\{/g, "{").replace(/\/\*[\s\S]*?\*\//g, "");
  const skin = [];
  for (const m of body.matchAll(/([a-z-]+):\s*([^;]+);/g)) {
    const value = ADMITTED_IN.has(m[1]) ? m[2].replace(ADMITTED_EXTENT, "") : m[2];
    if (STRICT_LITERAL.test(value) || NAMED.test(value)) skin.push(`${m[1]}: ${m[2]}`);
  }
  return { preludes, skin };
}

// kitCss() under the strict pattern: every literal colour, length or percentage
// in a declaration fails, except the structural values named here by
// component, property and exact value. A new `%` or `dvh` literal fails.
const KIT_ADMITTED = new Set([
  "Dialog | background-color: color-mix(in oklab, var(--dk-color-role-text) 40%, transparent)",
  "Dialog | top: 50%",
  "Dialog | left: 50%",
  "DataTable | width: 100%",
  "AppShell | top: 100%",
  "AppShell | max-height: calc(100dvh - var(--dk-layout-shell-bar))",
]);

/** `<component> | <property>: <value>` for each declaration of a kitCss() text carrying a strict literal. */
function strictKitLiterals(css) {
  const out = [];
  let component = "";
  for (const line of css.split("\n")) {
    const c = /^\/\* (\w+) \*\/$/.exec(line);
    if (c) component = c[1];
    const m = /^\s+([a-z-]+):\s*([^;]+);$/.exec(line);
    if (m && m[1] !== "--dk-kit-states" && (STRICT_LITERAL.test(m[2]) || NAMED.test(m[2]))) out.push(`${component} | ${m[1]}: ${m[2]}`);
  }
  return out;
}

test("kitCss() under the strict literal pattern: only the named structural values are admitted", () => {
  const found = strictKitLiterals(kitCss());
  assert.deepEqual(found.filter((f) => !KIT_ADMITTED.has(f)), []);
  // Each admission is still in use; a stale one is removed rather than kept.
  assert.deepEqual([...KIT_ADMITTED].filter((a) => !found.includes(a)), []);
  // Seeded violations: a new percentage or viewport length, and an admitted value on another property, are reported.
  const seeded = "/* AppShell */\n.x {\n  width: 50%;\n  height: 90dvh;\n  left: 100%;\n}\n";
  assert.deepEqual(strictKitLiterals(seeded).filter((f) => !KIT_ADMITTED.has(f)), ["AppShell | width: 50%", "AppShell | height: 90dvh", "AppShell | left: 100%"]);
});

test("conditions.css ships no skin: the source's literal appears only in @media preludes, never in a declaration", async () => {
  const json = exampleJson();
  const md = json.layout.breakpoint.md.$value;
  const bar = json.layout.shell.bar.$value;
  const share = json.budgets.shell.max_pinned_share.$value;
  const c = await compileSource({ sourcePath: EXAMPLE_SOURCE, rootDir: ROOT, kit: [shellEntry] });
  const { preludes, skin } = conditionLiterals(c.outputs["conditions.css"]);
  // Each prelude's length equals the source's own value.
  assert.deepEqual(preludes, [`(width >= ${md.value}${md.unit})`, `(height < ${computedLength(bar.value / share)}${bar.unit})`]);
  assert.deepEqual(skin, []);
  assert.ok(c.outputs["conditions.css"].includes("max-height: 100dvh;"), "the admitted extent is present, and admitted by name");
  // The fixture's unconditional rules hold to the same rule.
  assert.deepEqual(conditionLiterals(renderRules(shellEntry.styles.rules)).skin, []);

  // Seeded violation: a conditional rule with a literal padding is reported.
  const seeded = { def: { name: "Seeded" }, styles: { rules: [{ when: "wide", selector: ".x", decls: { padding: "12px" } }] } };
  const bad = await compileSource({ sourcePath: EXAMPLE_SOURCE, rootDir: ROOT, kit: [seeded] });
  assert.deepEqual(conditionLiterals(bad.outputs["conditions.css"]).skin, ["padding: 12px"]);
  // And the admission is by name only: another viewport extent is reported.
  assert.deepEqual(conditionLiterals("@media (width >= 768px) { .x { max-height: 90dvh; width: 50%; } }").skin, ["max-height: 90dvh", "width: 50%"]);
  // Only the whole token, and only in height or max-height: 1100dvh, 100.5dvh and 100dvh in a width are reported.
  assert.deepEqual(conditionLiterals("@media (width >= 768px) { .x { max-height: 1100dvh; height: 100.100dvh; width: 100dvh; min-height: calc(100dvh - var(--dk-a)); } }").skin, [
    "max-height: 1100dvh",
    "height: 100.100dvh",
    "width: 100dvh",
    "min-height: calc(100dvh - var(--dk-a))",
  ]);
  assert.deepEqual(conditionLiterals("@media (width >= 768px) { .x { height: 100dvh; max-height: calc(100dvh - var(--dk-a)); } }").skin, []);

  // The default kit (ALL) holds to the same rule: the AppShell's `wide` and `short` rules are the shipped file.
  const plain = await compileSource({ sourcePath: EXAMPLE_SOURCE, rootDir: ROOT });
  const shipped = conditionLiterals(plain.outputs["conditions.css"]);
  assert.deepEqual(shipped.skin, []);
  const expected = [];
  if (plain.report.conditions.wide.rules > 0) expected.push(`(width >= ${md.value}${md.unit})`);
  if (plain.report.conditions.short.rules > 0) expected.push(`(height < ${computedLength(bar.value / share)}${bar.unit})`);
  assert.deepEqual(shipped.preludes, expected);
  assert.ok(plain.report.conditions.wide.rules > 0 && plain.report.conditions.short.rules > 0, "the kit names both conditions");
});

test("every token the kit reads is provided by the example source; a source missing a group is named", async () => {
  const provided = async (json) => {
    const c = await compileJson(json, "contract");
    try {
      return kitTokenContract().filter((n) => !c.outputs["tokens.css"].includes(`${n}:`));
    } finally {
      c.cleanup();
    }
  };
  assert.deepEqual(await provided(exampleJson()), []);
  const noSpace = exampleJson();
  delete noSpace.space;
  const missing = await provided(noSpace);
  assert.ok(missing.includes("--dk-space-scale-2") && missing.includes("--dk-space-radius-md"));
});

// ---------------------------------------------------------------- required state props

test("omitting empty, loading, error or filteredEmpty on RecordListPage is a compile error", () => {
  const tsc = path.join(ROOT, "node_modules", "typescript", "bin", "tsc");
  const flags = ["--noEmit", "--strict", "--skipLibCheck", "--jsx", "react-jsx", "--module", "nodenext", "--moduleResolution", "nodenext", "--target", "es2022"];
  const fixture = path.join(ROOT, "test", "fixtures", "types", "record-list-page.tsx");
  // The fixture, with its four @ts-expect-error lines, compiles clean.
  execFileSync(process.execPath, [tsc, ...flags, fixture], { cwd: ROOT, stdio: "pipe" });

  // Seeded violation: the same file without the directives must fail, naming each missing prop.
  const neg = path.join(ROOT, "test", "fixtures", "types", "negative.tmp.tsx");
  fs.writeFileSync(neg, fs.readFileSync(fixture, "utf8").replace(/^\s*\/\/ @ts-expect-error.*\n/gm, ""));
  try {
    let out = "";
    assert.throws(() => execFileSync(process.execPath, [tsc, ...flags, neg], { cwd: ROOT, stdio: "pipe" }), (e) => {
      out = String(e.stdout);
      return true;
    });
    for (const prop of ["empty", "loading", "error", "filteredEmpty"]) {
      assert.match(out, new RegExp(`TS2741: Property '${prop}' is missing`), `${prop} is required`);
    }
    assert.equal((out.match(/error TS/g) ?? []).length, 4);
  } finally {
    fs.rmSync(neg, { force: true });
  }
});

// ---------------------------------------------------------------- the specimen

test("the specimen renders components x variants x states cells equal to the data: 56 cells for 8 components", async () => {
  assert.equal(cellsOf().length, 56);
  const byComponent = {};
  for (const c of cellsOf()) byComponent[c.component] = (byComponent[c.component] ?? 0) + 1;
  assert.deepEqual(byComponent, { Button: 18, TextInput: 5, Select: 6, Checkbox: 6, Switch: 6, Tabs: 6, Dialog: 5, DataTable: 4 });

  const sp = await writeSpecimen({ name: "specimen-count" });
  try {
    assert.equal((sp.html.match(/ data-component="/g) ?? []).length, 56);
    assert.equal((sp.html.match(/data-variant="primary" data-state="hover"/g) ?? []).length, 1);
    assert.match(sp.html, /<html lang="en" data-design-identity="undeclared">/);
    assert.match(sp.html, /id="identity-banner"/);
    assert.match(sp.html, /id="board"/);
    // Five RecordListPage states and the two AppShell variants.
    assert.equal((sp.html.match(/data-pattern-state="/g) ?? []).length, 7);
    assert.match(sp.html, /data-pattern-state="sidebar"/);
    assert.match(sp.html, /data-pattern-state="topbar"/);
    const embedded = JSON.parse(/<script type="application\/json" id="dk-specimen-cells">([\s\S]*?)<\/script>/.exec(sp.html)[1]);
    assert.deepEqual(embedded, cellsOf());
    // Every colour in the board reads a token; the page has no literal colour of its own.
    assert.doesNotMatch(sp.html.replace(/<script[\s\S]*?<\/script>/g, ""), /style="[^"]*#[0-9a-f]{3,6}/i);
  } finally {
    sp.cleanup();
  }
});

test("design-kit specimen writes the file and --check exits 1 after one byte changes", async () => {
  const c = await compileJson(exampleJson(), "specimen-cli");
  try {
    const run = async (...a) => {
      const lines = [];
      const code = await main([...a, "--root", c.dir], (s) => lines.push(s));
      return { code, lines };
    };
    assert.deepEqual(await run("specimen"), { code: 0, lines: ["design-kit: wrote specimen.html"] });
    assert.deepEqual(await run("specimen", "--check"), { code: 0, lines: ["design-kit: specimen matches a fresh render"] });
    const f = path.join(c.dir, "specimen.html");
    const html = fs.readFileSync(f, "utf8");
    fs.writeFileSync(f, html.replaceAll("\n", "\r\n"));
    assert.equal((await run("specimen", "--check")).code, 0, "git checked the file out with CRLF");
    fs.writeFileSync(f, html.replace("Save changes", "Save change"));
    assert.equal((await run("specimen", "--check")).code, 1);
  } finally {
    c.cleanup();
  }
});

test("check-states refuses a specimen that lists no cells instead of reporting zero findings", async () => {
  const dir = tmpDir("nocells");
  try {
    const f = path.join(dir, "s.html");
    fs.writeFileSync(f, '<!doctype html><script type="application/json" id="dk-specimen-cells">[]</script>');
    await assert.rejects(checkStates(f, ROOT), /lists no cells/);
    fs.writeFileSync(f, "<!doctype html><p>not a specimen</p>");
    await assert.rejects(checkStates(f, ROOT), /no #dk-specimen-cells block/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the page server does not serve a sibling directory that shares the root's prefix", async () => {
  const parent = tmpDir("serve");
  try {
    fs.mkdirSync(path.join(parent, "b"));
    fs.mkdirSync(path.join(parent, "bc"));
    fs.writeFileSync(path.join(parent, "b", "ok.html"), "ok");
    fs.writeFileSync(path.join(parent, "bc", "secret.txt"), "secret");
    const server = await serveDir(path.join(parent, "b"));
    try {
      const get = (p) =>
        new Promise((resolve) => {
          const u = new URL(server.url);
          http.get({ host: u.hostname, port: u.port, path: p }, (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode));
          });
        });
      assert.equal(await get("/ok.html"), 200);
      assert.equal(await get("/../bc/secret.txt"), 404);
      assert.equal(await get("/%E0%A4%A"), 400, "a malformed escape is a bad request, not a crash");
    } finally {
      await server.close();
    }
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- the state check (published exec door)

let shippedRun;
const shipped = () => {
  shippedRun ??= (async () => {
    const sp = await writeSpecimen({ name: "shipped" });
    try {
      return await checkStates(sp.file, ROOT);
    } finally {
      sp.cleanup();
    }
  })();
  return shippedRun;
};

const cellOf = (cov, id) => cov.cells.find((c) => c.id === id);

test("check-states: every shipped state cell has a token-derived delta; focus-visible is unknown(focus-visible-not-emulated)", async (t) => {
  if (!(await needDoor(t, assert))) return;
  const cov = await shipped();
  assert.equal(cov.instrument, "@qontinui/ui-bridge-wrapper@0.12.0");
  assert.deepEqual(cov.summary, { cells: 56, measured: 36, baseline: 10, unknown: 10, findings: 0 });
  assert.deepEqual(cov.findings, []);

  const hover = cellOf(cov, "cell-button-primary-hover");
  assert.deepEqual(
    { status: hover.status, n: hover.changedProperties, props: hover.properties, token: hover.tokenDerived, complete: hover.complete },
    { status: "measured", n: 1, props: ["backgroundColor"], token: true, complete: true },
  );
  // A disabled control looks different from an enabled one, through tokens only.
  const disabled = cellOf(cov, "cell-button-primary-disabled");
  assert.deepEqual(disabled.properties, ["color", "backgroundColor", "border"]);
  assert.equal(disabled.complete, true);
  const selected = cellOf(cov, "cell-data-table-default-selected");
  assert.equal(selected.status, "measured");
  assert.equal(selected.complete, true);

  const unknown = cov.cells.filter((c) => c.status === "unknown");
  assert.equal(unknown.length, 10);
  for (const c of unknown) {
    assert.equal(c.state, "focus-visible");
    assert.equal(c.unknown, "unknown(focus-visible-not-emulated)");
    assert.equal(c.complete, null);
    assert.equal(c.changedProperties, null);
  }
  for (const c of cov.cells.filter((x) => x.status === "measured")) assert.equal(c.complete, true, c.id);
});

test("check-states: a Button whose hover rule is removed is a cell with no delta, and the shipped Button is not", async (t) => {
  if (!(await needDoor(t, assert))) return;
  const stateless = COMPONENTS.map((e) =>
    e.def.name === "Button" ? { ...e, styles: { ...e.styles, rules: e.styles.rules.filter((r) => !/\.dk-button\[data-variant="\w+"\]:not\(:disabled\):not\(\[data-dk-state\]\):hover/.test(r.selector)) } } : e,
  );
  const sp = await writeSpecimen({ kitCss: kitCss(stateless), name: "stateless" });
  try {
    const cov = await checkStates(sp.file, ROOT);
    assert.deepEqual(
      cov.findings.map((f) => [f.id, f.finding]),
      [
        ["cell-button-primary-hover", "no-delta"],
        ["cell-button-secondary-hover", "no-delta"],
        ["cell-button-quiet-hover", "no-delta"],
      ],
    );
    assert.deepEqual(cellOf(cov, "cell-button-primary-hover").changedProperties, 0);
    assert.equal(cellOf(cov, "cell-button-primary-hover").complete, false);
    // The unrelated active state of the same button is still complete.
    assert.equal(cellOf(cov, "cell-button-primary-active").complete, true);
  } finally {
    sp.cleanup();
  }
  // The shipped Button has none.
  assert.deepEqual((await shipped()).findings.filter((f) => f.id.startsWith("cell-button-")), []);
});

test("check-states: a hover that sets a literal colour is a non-token delta", async (t) => {
  if (!(await needDoor(t, assert))) return;
  const literal = COMPONENTS.map((e) =>
    e.def.name === "Button"
      ? { ...e, styles: { ...e.styles, rules: e.styles.rules.map((r) => (r.selector === '.dk-button[data-variant="primary"]:not(:disabled):not([data-dk-state]):hover' ? { ...r, decls: { "background-color": "#ff0000" } } : r)) } }
      : e,
  );
  const sp = await writeSpecimen({ kitCss: kitCss(literal), name: "literal" });
  try {
    const cov = await checkStates(sp.file, ROOT);
    assert.deepEqual(cov.findings, [
      {
        id: "cell-button-primary-hover",
        finding: "non-token-delta",
        detail: "Button primary hover: backgroundColor is not a var(--dk-*) read",
      },
    ]);
    assert.equal(cellOf(cov, "cell-button-primary-hover").tokenDerived, false);
  } finally {
    sp.cleanup();
  }
});

test("design-kit check-states writes state-coverage.json and exits 0 when every cell is complete", async (t) => {
  if (!(await needDoor(t, assert))) return;
  const sp = await writeSpecimen({ name: "cli-check" });
  try {
    const lines = [];
    const code = await main(["check-states", sp.file, "--root", ROOT, "--file", path.relative(ROOT, path.join(sp.dir, "state-coverage.json"))], (s) => lines.push(s));
    assert.equal(code, 0);
    assert.match(lines.at(-1), /^design-kit check-states: 56 cells, 36 measured, 10 baseline, 10 unknown, 0 findings \(@qontinui\/ui-bridge-wrapper@0\.12\.0\)$/);
    const written = JSON.parse(fs.readFileSync(path.join(sp.dir, "state-coverage.json"), "utf8"));
    assert.equal(written.schema, 1);
    assert.equal(written.cells.length, 56);
  } finally {
    sp.cleanup();
  }
});

// ---------------------------------------------------------------- validate-guide on a page

test("validate-guide: the specimen conforms to its own generated guide; a hand-rolled button reddens four rules", async (t) => {
  if (!(await needDoor(t, assert))) return;
  const sp = await writeSpecimen({ name: "vguide" });
  try {
    const guideFile = path.join(sp.dir, "guide.json");
    fs.writeFileSync(guideFile, sp.outputs["design-kit-specimen.styleguide.uibridge.json"]);
    const clean = await validateGuide(guideFile, sp.file, ROOT);
    assert.deepEqual(clean.failures, []);
    assert.equal(clean.rules, 14);
    assert.ok(clean.elements > 200);

    // Seeded violation: a button the kit did not render, on the same tokens.
    const hand = path.join(sp.dir, "hand.html");
    fs.writeFileSync(
      hand,
      `<!doctype html><html><head><style>${sp.outputs["tokens.css"]}</style></head><body><button id="hand" type="button" style="background-color:#ff0000;border-radius:7px">Go</button></body></html>`,
    );
    const bad = await validateGuide(guideFile, hand, ROOT);
    // Rules no element answers to are listed, not passed.
    assert.ok(bad.unmatchedRules.includes("tabs-states-declared"));
    assert.deepEqual(clean.unmatchedRules, []);
    assert.deepEqual(bad.failures.map((f) => [f.elementId, f.ruleId]).sort(), [
      ["dom-hand", "border-radius-on-scale"],
      ["dom-hand", "button-state-declaration"],
      ["dom-hand", "font-size-on-scale"],
      ["dom-hand", "palette-background-color"],
    ]);

    const lines = [];
    const code = await main(["validate-guide", guideFile, hand, "--root", ROOT], (s) => lines.push(s));
    assert.equal(code, 1);
    assert.match(lines.at(-1), /^design-kit validate-guide: 1 elements, 14 rules, 4 failures \(@qontinui\/ui-bridge-wrapper@0\.12\.0\)$/);
  } finally {
    sp.cleanup();
  }
});

test("validate-guide: a page with no registered elements is unknown (exit 3), never a pass", async (t) => {
  if (!(await needDoor(t, assert))) return;
  const sp = await writeSpecimen({ name: "empty-page" });
  try {
    const guideFile = path.join(sp.dir, "guide.json");
    fs.writeFileSync(guideFile, sp.outputs["design-kit-specimen.styleguide.uibridge.json"]);
    const empty = path.join(sp.dir, "empty.html");
    fs.writeFileSync(empty, "<!doctype html><html><head></head><body></body></html>");
    const lines = [];
    const code = await main(["validate-guide", guideFile, empty, "--root", ROOT], (s) => lines.push(s));
    assert.equal(code, 3);
    assert.match(lines[0], /^design-kit: unknown\((no-elements|instrument-cannot-read)\)/);
  } finally {
    sp.cleanup();
  }
});

void tmpDir;

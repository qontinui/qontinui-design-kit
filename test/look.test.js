// The design source's in_use(...) values, main_colours and without, and what the outputs and the look say of them.
import test from "node:test";
import assert from "node:assert/strict";
import { compileSource, compileStyle, parseSource, SourceError } from "../dist/index.js";
import { generateSpecimen } from "../dist/specimen/render.js";
import { leaf, mkProject } from "./project.js";

const SHIPS = "in_use(qontinui/qontinui-web@c44d493)";
const refused = (src, needle) => assert.throws(() => parseSource(src), (e) => e instanceof SourceError && e.problems.length === 1 && e.message.includes(needle), needle);

async function compile(source) {
  const p = mkProject(source);
  try {
    const r = await compileSource({ sourcePath: p.sourcePath, rootDir: p.dir });
    const style = compileStyle(r, { rootDir: p.dir, designDir: "design" }).style;
    return { ...r, style, part: (id) => style.look.parts.find((x) => x.part === id), leaf: (path) => style.leaves.find((l) => l.path === path) };
  } finally {
    p.cleanup();
  }
}
const withExt = (ext, groups) => ({ $extensions: { qontinui: { name: "shop", ...ext } }, ...groups });

const ROLES = ["surface", "text", "muted", "accent", "accent-text", "control", "control-text", "border", "field", "field-text", "link"];
const roles = (source, value = "#123456") => Object.fromEntries(ROLES.map((n) => [n, leaf("color", value, source)]));
const families = (sans, mono = "declared") => ({ sans: leaf("fontFamily", "Geist, sans-serif", sans), mono: leaf("fontFamily", ["Geist Mono", "monospace"], mono) });

test("an in_use identity value is accepted, goes into every output and counts as not decided", async () => {
  const r = await compile({ color: { role: roles(SHIPS) }, type: { family: families("declared") } });
  assert.match(r.outputs["tokens.css"], /--dk-color-role-surface: #123456;/);
  assert.match(r.outputs["theme.css"], /--color-surface: var\(--dk-color-role-surface\);/);
  assert.match(r.outputs["tokens.ts"], /export const identity = "in_use" as const;/);
  assert.equal(r.report.groups.color.state, "in_use");
  assert.equal(r.report.groups.color.counts.in_use, 11);
  assert.deepEqual(r.report.identity, { state: "in_use", system_fallbacks: [] });
  assert.equal(r.report.in_use.length, 11);
  assert.deepEqual(r.report.in_use[0], { path: "color.role.accent", source: SHIPS });
  const guide = JSON.parse(r.outputs["shop.styleguide.uibridge.json"] ?? r.outputs["design.styleguide.uibridge.json"]);
  assert.equal(guide.look.in_use.length, 11);
  assert.deepEqual(r.leaf("color.role.link"), { path: "color.role.link", group: "color", type: "color", state: "in_use", source: SHIPS, value: "#123456", css: "#123456", stands_in: null, reason: null });
  assert.equal(r.part("interface_colours").state, "in_use");
  assert.equal(r.part("interface_colours").stands_in, "the colours in use today");
});

test("a group of declared and in_use values is mixed, never declared", async () => {
  const { report } = await compile({ space: { a: leaf("dimension", "4px", "declared"), b: leaf("dimension", "8px", SHIPS) } });
  assert.equal(report.groups.space.state, "mixed");
});

test("in_use needs a value and the commit it was read at", () => {
  refused({ color: { a: leaf("color", undefined, SHIPS) } }, "in_use leaf has no $value");
  for (const s of ["in_use", "in_use()", "in_use(qontinui-web)", "in_use(qontinui-web@main)", "in_use(@c44d493)"]) {
    refused({ color: { a: leaf("color", "#fff", s) } }, "in_use must say where the value ships");
  }
  assert.equal(parseSource({ color: { a: leaf("color", "#fff", "in_use(qontinui-web@c44d493)") } }).leaves[0].source.arg, "qontinui-web@c44d493");
});

test("a source without in_use, main_colours or without leaves no trace of them in the report or the guide", async () => {
  const r = await compile(withExt({}, { color: { role: { surface: leaf("color", "#fff", "declared") } } }));
  const report = JSON.parse(r.outputs["compile-report.json"]);
  for (const k of ["in_use", "main_colours", "without"]) assert.ok(!(k in report), k);
  assert.ok(!("in_use" in report.groups.color.counts));
  assert.ok(!("look" in JSON.parse(r.outputs["shop.styleguide.uibridge.json"])));
});

const brand = { brand: { primary: leaf("color", "#336699", "declared"), ink: leaf("color", "#111111", SHIPS) } };
const named = [
  { path: "color.brand.primary", name: "Ocean", used_for: "Buttons and links." },
  { path: "color.brand.ink", name: "Ink", used_for: "Headlines." },
];

test("main_colours keeps its order through the report, the guide and the look", async () => {
  const r = await compile(withExt({ main_colours: named }, { color: brand }));
  assert.deepEqual(r.report.main_colours.map((c) => [c.name, c.value]), [["Ocean", "#336699"], ["Ink", "#111111"]]);
  assert.deepEqual(JSON.parse(r.outputs["shop.styleguide.uibridge.json"]).look.main_colours[0], { ...named[0], state: "decided", value: "rgb(51, 102, 153)" });
  assert.deepEqual(r.style.look.main_colours, [
    { ...named[0], state: "decided", value: "#336699" },
    { ...named[1], state: "in_use", value: "#111111" },
  ]);
  // As undecided as its least decided leaf.
  assert.deepEqual(r.part("main_colours"), {
    part: "main_colours",
    name: "Main colours",
    state: "in_use",
    values: ["#336699", "#111111"],
    leaves: ["color.brand.primary", "color.brand.ink"],
    stands_in: "the colours in use today",
    reason: null,
  });
});

test("main_colours is refused without a name, without a use, twice, empty, above six, and for a path that is no colour", async () => {
  const src = (main_colours) => withExt({ main_colours }, { color: brand });
  refused(src([{ path: "color.brand.primary", used_for: "Buttons." }]), "color.brand.primary): has no name");
  refused(src([{ path: "color.brand.primary", name: "Ocean" }]), "has no used_for");
  refused(src([named[0], named[0]]), "is listed twice");
  refused(src([]), "a list of 1 to 6");
  refused(src(Array.from({ length: 7 }, (_, i) => ({ ...named[0], path: `color.c${i}` }))), "a list of 1 to 6");
  refused(src([{ ...named[0], path: "type.family.sans" }]), "path of a colour");
  refused(src([{ ...named[0], nmae: "x" }]), 'unknown key "nmae"');
  await assert.rejects(compile(src([{ ...named[0], path: "color.brand.gone" }])), /color\.brand\.gone names no colour/);
  await assert.rejects(compile(withExt({ main_colours: [{ ...named[0], path: "color.hue" }] }, { color: { hue: leaf("number", 210, "declared") } })), /color\.hue is number, not a colour/);
});

test("the look has five parts in one order, and a product that decided nothing says so for each", async () => {
  const r = await compile({});
  assert.deepEqual(
    r.style.look.parts.map((p) => [p.part, p.state, p.stands_in]),
    [
      ["logo", "undecided", "the product's name as text"],
      ["main_colours", "undecided", "the device's own colours"],
      ["typeface", "undecided", "the device's own typeface"],
      ["interface_colours", "undecided", "the device's own colours"],
      ["code_typeface", "undecided", "the device's own code typeface"],
    ],
  );
  assert.equal(r.leaf("color.role.surface").stands_in, "Canvas");
  assert.equal(r.leaf("color.role.surface").value, null, "a platform keyword is never recorded as the product's value");
});

test("every undeclared entry of the report is an undecided leaf, and the two that are not about the look are in no part", async () => {
  const r = await compile({ color: brand });
  const undecided = r.style.leaves.filter((l) => l.state === "undecided").map((l) => l.path);
  assert.deepEqual(undecided, r.report.undeclared.map((u) => u.path));
  assert.ok(undecided.includes("budgets.shell.max_pinned_share") && undecided.includes("layout.shell.bar"));
  const inParts = r.style.look.parts.flatMap((p) => p.leaves);
  assert.ok(!inParts.includes("budgets.shell.max_pinned_share") && !inParts.includes("layout.shell.bar"));
});

test("a typeface that ships undecided is named as what stands in; an undecided one beside a decided one still counts", async () => {
  const r = await compile({ type: { family: families(SHIPS) } });
  assert.deepEqual([r.part("typeface").state, r.part("typeface").values, r.part("typeface").stands_in], ["in_use", ["Geist"], "Geist"]);
  assert.deepEqual([r.part("code_typeface").state, r.part("code_typeface").values, r.part("code_typeface").stands_in], ["decided", ["Geist Mono"], null]);
  const mixed = await compile({ type: { family: { ...families("declared"), display: leaf("fontFamily", undefined, "undeclared") } } });
  assert.equal(mixed.part("typeface").state, "undecided");
  assert.equal(mixed.part("typeface").stands_in, "the device's own typeface where none is decided");
});

test("a declared alias of a value nobody decided is not decided either", async () => {
  const r = await compile({ color: { brand: { ink: leaf("color", "#111111", SHIPS) }, role: { ...roles("declared"), text: leaf(undefined, "{color.brand.ink}", "declared") } } });
  assert.equal(r.leaf("color.role.text").state, "in_use");
  assert.equal(r.leaf("color.role.link").state, "decided");
});

test("a shadow with a colour nobody decided is not decided, as one value and as a list", async () => {
  const px = (value) => ({ value, unit: "px" });
  const layer = (color) => ({ color, offsetX: px(0), offsetY: px(1), blur: px(2), spread: px(0) });
  const r = await compile({
    color: { brand: { ink: leaf("color", "#111111", SHIPS), sky: leaf("color", "#336699", "declared") } },
    space: {
      depth: {
        one: leaf("shadow", layer("{color.brand.ink}"), "declared"),
        list: leaf("shadow", [layer("{color.brand.sky}"), layer("{color.brand.ink}")], "declared"),
        good: leaf("shadow", layer("{color.brand.sky}"), "declared"),
      },
    },
  });
  assert.deepEqual(["one", "list", "good"].map((n) => r.leaf(`space.depth.${n}`).state), ["in_use", "in_use", "decided"]);
});

test("a main colour that is also a role counts toward the interface colours, one that is not does not", async () => {
  const main_colours = [{ path: "color.role.accent", name: "Ink", used_for: "Buttons." }, { path: "color.brand.sky", name: "Sky", used_for: "Headlines." }];
  const color = { brand: { sky: leaf("color", "#336699", SHIPS) }, role: { ...roles("declared"), accent: leaf("color", "#111111", SHIPS) } };
  const part = (await compile(withExt({ main_colours }, { color }))).part("interface_colours");
  assert.equal(part.state, "in_use");
  assert.ok(part.leaves.includes("color.role.accent") && !part.leaves.includes("color.brand.sky"), part.leaves.join());
});

test("the report and the style guide say of a main colour what compiled.json says: a role that takes an undecided colour is undecided", async () => {
  const color = { brand: { p: leaf("color", "#111111", SHIPS) }, role: { accent: leaf("color", "{color.brand.p}", "declared") } };
  const r = await compile(
    withExt({ main_colours: [{ path: "color.role.accent", name: "Ink", used_for: "Buttons." }, { path: "color.role.link", name: "Link", used_for: "Links." }] }, { color }),
  );
  const want = [["color.role.accent", "in_use"], ["color.role.link", "undecided"]];
  const states = (xs) => xs.map((c) => [c.path, c.state]);
  assert.deepEqual(states(r.style.look.main_colours), want);
  assert.deepEqual(states(JSON.parse(r.outputs["shop.styleguide.uibridge.json"]).look.main_colours), want);
  assert.deepEqual(states(r.report.main_colours), want);
});

test("an authored value without a ref is a draft nobody was told of: in use, not decided", async () => {
  const r = await compile({ space: { a: leaf("dimension", "4px", "authored"), b: leaf("dimension", "8px", "authored(89e57068)"), c: leaf("dimension", "{space.a}", "declared") } });
  assert.deepEqual(r.report.unverified_provenance.map((l) => l.path), ["space.a"]);
  assert.deepEqual(["space.a", "space.b", "space.c"].map((p) => r.leaf(p).state), ["in_use", "decided", "in_use"]);
  assert.equal(r.leaf("space.a").source, "authored");
});

test("without says the product has no such part, with the reason, and refuses a contradiction", async () => {
  const why = "The product shows no code.";
  const r = await compile(withExt({ without: { code_typeface: why } }, { type: { family: { sans: leaf("fontFamily", "Inter", "declared") } } }));
  assert.deepEqual(r.part("code_typeface"), { part: "code_typeface", name: "Code typeface", state: "none", values: [], leaves: [], stands_in: null, reason: why });
  assert.deepEqual(r.style.look.typefaces.map((t) => t.path), ["type.family.sans"]);
  assert.equal(r.leaf("type.family.mono").state, "none");
  refused(withExt({ without: { code_typeface: " " } }, {}), "without.code_typeface: needs the reason");
  refused(withExt({ without: { logo: "x" } }, {}), "design/assets.json, identity.logo");
  refused(withExt({ without: { main_colours: why }, main_colours: named }, { color: brand }), "keep one of the two");
  await assert.rejects(compile(withExt({ without: { code_typeface: why } }, { type: { family: families("declared") } })), /says the product has none, and states type\.family\.mono/);
});

test("without can name one colour role, and the part is judged by the roles the product has", async () => {
  const noLink = "The app has no link.";
  const most = Object.fromEntries(Object.entries(roles("declared")).filter(([n]) => n !== "link"));
  const r = await compile(withExt({ without: { "color.role.link": noLink } }, { color: { role: most } }));
  assert.deepEqual([r.part("interface_colours").state, r.part("interface_colours").stands_in, r.part("interface_colours").reason], ["decided", null, null]);
  assert.deepEqual([r.leaf("color.role.link").state, r.leaf("color.role.link").stands_in, r.leaf("color.role.link").reason], ["none", null, noLink]);
  const open = await compile({ color: { role: most } });
  assert.deepEqual([open.part("interface_colours").state, open.part("interface_colours").stands_in], ["undecided", "the device's own colours where none is decided"], "without the sentence nobody decided it");
  // Nobody has to decide a role the product has nothing for: not in the report, not in tokens.ts, not in the specimen's banner.
  const said = { link: "color.role.link", type: { family: families("declared") } };
  const whole = async (ext) => (await compile(withExt(ext, { color: { role: most }, type: said.type }))).report;
  assert.deepEqual([(await whole({})).identity.state, (await whole({})).undeclared.some((u) => u.path === said.link)], ["undeclared", true]);
  const settled = await whole({ without: { [said.link]: noLink } });
  assert.deepEqual([settled.identity.state, settled.undeclared.some((u) => u.path === said.link), settled.identity.system_fallbacks], ["declared", false, [said.link]]);

  const film = "A film has no controls.";
  // A shade follows its role, also when the source states it as undeclared.
  const shade = await compile(withExt({ without: { "color.role.control": film } }, { color: { role: { "control-hover": leaf("color", undefined, "undeclared") } } }));
  assert.deepEqual([shade.leaf("color.role.control-hover").state, shade.leaf("color.role.control-hover").reason], ["none", film]);

  const none = await compile(withExt({ without: Object.fromEntries(ROLES.map((n) => [`color.role.${n}`, n === "link" ? noLink : film])) }, {}));
  assert.deepEqual([none.part("interface_colours").state, none.part("interface_colours").reason], ["none", `${film} ${noLink}`]);

  refused(withExt({ without: { "color.role.link": "" } }, {}), "without.color.role.link: needs the reason");
  refused(withExt({ without: { "color.brand": noLink } }, {}), "a single colour role is color.role.<name>");
  await assert.rejects(compile(withExt({ without: { "color.role.lnk": noLink } }, {})), /without\.color\.role\.lnk: no such colour role; the roles are surface, /);
  await assert.rejects(compile(withExt({ without: { "color.role.link": noLink } }, { color: { role: roles("declared") } })), /says the product has none, and states color\.role\.link/);
  await assert.rejects(compile(withExt({ without: { "color.role.link": noLink }, main_colours: [{ path: "color.role.link", name: "Blue", used_for: "Links." }] }, { color: { role: most } })), /also lists color\.role\.link in main_colours/);
  await assert.rejects(compile(withExt({ without: { "color.role.accent": film }, main_colours: [{ path: "color.role.accent-hover", name: "Blue", used_for: "x" }] }, { color: { role: { "accent-hover": leaf("color", undefined, "undeclared") } } })), /also lists color\.role\.accent-hover in main_colours/);
  await assert.rejects(compile(withExt({ without: { "color.role.accent": film } }, { color: { role: { "accent-hover": leaf("color", "#123456", "declared") } } })), /says the product has none, and states color\.role\.accent-hover/);
  await assert.rejects(compile(withExt({ without: { interface_colours: film }, main_colours: [{ path: "color.role.accent", name: "Blue", used_for: "x" }] }, {})), /main_colours lists color\.role\.accent, which is an interface colour/);
});

test("the specimen says that an identity in use is not decided, and adds nothing to one that is", () => {
  const html = (identity) => generateSpecimen({ tokensCss: "", entries: [], identity });
  assert.match(html("in_use"), /data-design-identity="in_use"[\s\S]*in use, not decided/);
  assert.doesNotMatch(html("declared"), /id="identity-banner"/);
});

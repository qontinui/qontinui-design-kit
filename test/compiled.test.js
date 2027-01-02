// design/compiled.json: its shape, its drift check, and that compile writes it for an app and for nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { LOOK_PARTS, parseAssets } from "../dist/index.js";
import { bytesFor, entry, manifest, sha, withApp } from "./app.js";
import { ROOT } from "./helpers.js";
import { leaf } from "./project.js";

const SHIPS = "in_use(shop@c44d493)";
const source = {
  $extensions: { qontinui: { name: "shop", main_colours: [{ path: "color.brand.primary", name: "Ocean", used_for: "Buttons and links." }] } },
  color: { brand: { primary: leaf("color", "#336699", "declared") } },
  type: { family: { sans: leaf("fontFamily", "Inter, sans-serif", "declared"), mono: leaf("fontFamily", "'Geist Mono', monospace", SHIPS) } },
};
const LOGO = "public/media/brand/logo.svg";
const INTER = ["Inter-Regular.woff2", "Inter-Bold.woff2"].map((n) => `public/media/fonts/inter/${n}`);
const STUDIO = "public/image-slots/studio-manifest.json";
const HERO = "public/image-slots/hero.webp";
const studio = {
  generated_by: "qontinui-studio",
  slots: {
    "home.hero": {
      files: { webp: "hero.webp" },
      sha256: { webp: sha(bytesFor(HERO)) },
      ai_generated: true,
      binding: { alt_text: "A path in the hills" },
      licence: { commercial_use: "yes", source: "https://example.com/terms", tos_reviewed: "2026-10-01" },
    },
    "home.icon": { files: {}, sha256: {}, binding: { icon: "lucide:map" } },
  },
};
const app = (over = {}) => ({
  source,
  files: { [LOGO]: null, [INTER[0]]: null, [INTER[1]]: null, "src-tauri/icons/icon.png": null, "design/sources/images/hero.png": null, [STUDIO]: studio, [HERO]: null, "test/fixtures/a.png": null, "test/fixtures/b.png": null },
  assets: manifest({
    identity: { logo: LOGO },
    // Out of order on purpose.
    files: [
      entry(INTER[0], "fonts", { licence: "OFL-1.1", origin: "vendored" }),
      entry(LOGO, "brand", { role: "logo", title: "Shop logo" }),
      entry(INTER[1], "fonts", { licence: "OFL-1.1", origin: "vendored" }),
      entry("design/sources/images/hero.png", "images", { used_for: "unknown", alt: "unknown", title: "unknown", origin: "unknown", licence: "unknown", ai_generated: null }),
    ],
    framework_placed: [entry("src-tauri/icons/icon.png", "icons", { required_by: "Tauri reads it here.", alt: undefined, decorative: true })],
    managed_elsewhere: [{ directory: "public/image-slots", manifest: STUDIO, format: "qontinui-studio" }],
    libraries: [
      { kind: "icons", name: "lucide", used_for: "The icons of the console.", origin: "vendored", licence: "ISC", ai_generated: false },
      { kind: "font", name: "Geist Mono", family: "Geist Mono", provider: "google-fonts", used_for: "Code.", origin: "vendored", licence: "OFL-1.1", ai_generated: false },
    ],
    excluded: [{ glob: "test/**", reason: "test_fixture" }, { glob: "docs/**", reason: "documentation_screenshot" }],
  }),
  ...over,
});
const COMPILED = "design/compiled.json";

test("compile writes the look and the media beside the source, and compile --check accepts it", async () => {
  await withApp(app(), async (a) => {
    const r = await a.run("compile");
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /wrote design\/compiled\.json/);
    assert.ok(!fs.existsSync(path.join(a.dir, "src/design/compiled.json")), "never in the output directory");
    assert.equal((await a.run("compile", "--check")).code, 0);

    const c = a.readJson(COMPILED);
    assert.deepEqual(Object.keys(c), ["schema_version", "generated", "name", "title", "framework", "media_recorded", "look", "leaves", "media", "libraries", "excluded"]);
    assert.deepEqual([c.schema_version, c.name, c.title, c.framework, c.media_recorded], [1, "shop", "Shop", "vite", true]);
    assert.deepEqual(c.look.parts.map((p) => [p.part, p.state]), [["logo", "decided"], ["main_colours", "decided"], ["typeface", "decided"], ["interface_colours", "undecided"], ["code_typeface", "in_use"]]);
    assert.deepEqual(c.look.parts.map((p) => p.part), LOOK_PARTS.map((p) => p.part));
    assert.deepEqual(c.look.parts[0].values, [LOGO]);
    assert.deepEqual(c.look.main_colours, [{ path: "color.brand.primary", name: "Ocean", used_for: "Buttons and links.", state: "decided", value: "#336699" }]);

    // A typeface names its font files, or the library it is loaded from.
    const face = (p) => c.look.typefaces.find((t) => t.path === p);
    assert.deepEqual(face("type.family.sans"), { path: "type.family.sans", part: "typeface", state: "decided", family: "Inter", value: "Inter, sans-serif", files: [...INTER].sort(), library: null, stands_in: null });
    assert.deepEqual([face("type.family.mono").part, face("type.family.mono").family, face("type.family.mono").files, face("type.family.mono").library], ["code_typeface", "Geist Mono", [], "Geist Mono"]);

    assert.deepEqual(c.media.map((m) => [m.path, m.placement]), [
      ["design/sources/images/hero.png", "sources"],
      [HERO, "managed_elsewhere"],
      [LOGO, "media_root"],
      [INTER[1], "media_root"],
      [INTER[0], "media_root"],
      ["src-tauri/icons/icon.png", "framework_placed"],
    ]);
    assert.deepEqual(c.libraries.map((l) => [l.name, l.provider]), [["Geist Mono", "google-fonts"], ["lucide", null]]);
    assert.deepEqual(c.excluded, [{ reason: "test_fixture", files: 2 }, { reason: "documentation_screenshot", files: 0 }]);
  });
});

test("a file another manifest owns is listed once, as media, whatever an exclusion says", async () => {
  const x = app();
  const assets = { ...x.assets, excluded: [{ glob: "**/*.webp", reason: "test_fixture" }] };
  await withApp({ ...x, files: { ...x.files, "test/fixtures/c.webp": null, "test/fixtures/a.png": "x", "test/fixtures/b.png": "x" }, assets }, async (a) => {
    assert.equal((await a.run("compile")).code, 0);
    const c = a.readJson(COMPILED);
    assert.ok(c.media.some((m) => m.path === HERO));
    assert.deepEqual(c.excluded, [{ reason: "test_fixture", files: 1 }]);
  });
});

test("a page that another tool publishes is not counted, so publishing and removing one is no drift", async () => {
  const x = app();
  const page = { glob: "public/*/**", reason: "published_page" };
  const files = { ...x.files, "public/spring/index.html": "x", "public/spring/og.png": null };
  // Before or after the other reasons, one of which reaches the page too.
  const wide = { glob: "**/og.png", reason: "documentation_screenshot" };
  for (const excluded of [[page, wide, ...x.assets.excluded], [...x.assets.excluded, wide, page]]) {
    await withApp({ ...x, files, assets: { ...x.assets, excluded } }, async (a) => {
      assert.equal((await a.run("compile")).code, 0);
      const c = a.readJson(COMPILED);
      assert.deepEqual(c.excluded, [{ reason: "test_fixture", files: 2 }, { reason: "documentation_screenshot", files: 0 }]);
      assert.ok(c.media.some((m) => m.path === LOGO) && c.media.some((m) => m.path === HERO), "what the media root or another manifest holds stays listed");
      const drift = async () => (a.add(), (await a.run("compile", "--check")).code);
      for (const p of ["public/summer/index.html", "public/summer/og.png"]) a.write(p);
      assert.equal(await drift(), 0, "a second page is new");
      a.write("public/spring/og.png", bytesFor("public/spring/og.png", "again"));
      assert.equal(await drift(), 0, "one changed");
      fs.rmSync(path.join(a.dir, "public/summer"), { recursive: true });
      assert.equal(await drift(), 0, "one is gone");
      // The control: a file of a reason that is counted does drift.
      a.write("test/fixtures/c.png");
      assert.equal(await drift(), 1);
    });
  }
  await withApp({ ...x, files, assets: { ...x.assets, excluded: [page] } }, async (a) => {
    assert.equal((await a.run("compile")).code, 0);
    assert.deepEqual(a.readJson(COMPILED).excluded, []);
  });
});

test("every media entry has the same keys, whichever list it came from, and a fact nobody recorded is null", async () => {
  const keys = ["path", "placement", "category", "type", "content_type", "sha256", "bytes", "title", "used_for", "alt", "decorative", "origin", "licence", "licence_note", "licence_file", "ai_generated", "role", "source", "family", "required_by", "managed_by"];
  await withApp(app(), async (a) => {
    await a.run("compile");
    const { media } = a.readJson(COMPILED);
    for (const m of media) {
      assert.deepEqual(Object.keys(m), keys, m.path);
      assert.equal(m.sha256, sha(fs.readFileSync(path.join(a.dir, m.path))), m.path);
      assert.equal(m.bytes, fs.statSync(path.join(a.dir, m.path)).size, m.path);
    }
    const of = (p) => media.find((m) => m.path === p);
    assert.deepEqual(of(HERO), {
      path: HERO, placement: "managed_elsewhere", category: "images", type: "picture", content_type: "image/webp", sha256: sha(bytesFor(HERO)), bytes: bytesFor(HERO).length,
      title: "Home hero", used_for: 'Fills the picture place "home.hero".', alt: "A path in the hills", decorative: false, origin: "generated", licence: "commercial",
      licence_note: "The image generator's terms allow commercial use, read on 2026-10-01 (https://example.com/terms).", licence_file: null, ai_generated: true, role: null, source: null, family: null, required_by: null, managed_by: STUDIO,
    });
    const draft = of("design/sources/images/hero.png");
    assert.deepEqual([draft.title, draft.used_for, draft.alt, draft.ai_generated], [null, null, null, null]);
    assert.deepEqual([draft.origin, draft.licence], ["unknown", "unknown"], "the two closed lists keep their own word");
    assert.deepEqual([of("src-tauri/icons/icon.png").decorative, of("src-tauri/icons/icon.png").required_by, of(LOGO).role], [true, "Tauri reads it here.", "logo"]);
  });
});

test("the README shows the shape that is written: its manifest is read, and its entries have the keys of real ones, in order", async () => {
  const blocks = [...fs.readFileSync(path.join(ROOT, "README.md"), "utf8").matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
  const shown = JSON.parse(blocks.find((b) => b.includes('"schema_version": 1')));
  shown.files[0].sha256 = "0".repeat(64);
  assert.doesNotThrow(() => parseAssets(shown));
  const example = JSON.parse(blocks.find((b) => b.includes('"typefaces"')));
  await withApp(app(), async (a) => {
    await a.run("compile");
    const c = a.readJson(COMPILED);
    for (const [name, want, got] of [
      ...["parts", "main_colours", "typefaces"].map((k) => [`look.${k}`, example.look[k][0], c.look[k]]),
      ...["leaves", "media", "libraries", "excluded"].map((k) => [k, example[k][0], c[k]]),
    ]) {
      assert.ok(got.length > 0, name);
      for (const x of got) assert.deepEqual(Object.keys(x), Object.keys(want), name);
    }
    // The one entry of the example that no app fills in: every word of it is compile's own.
    assert.deepEqual(example.leaves[0], c.leaves.find((l) => l.path === example.leaves[0].path));
  });
});

test("unknown in any free text is null, in a file and in a library", async () => {
  const unknown = { role: "unknown", source: "unknown", licence_note: "unknown" };
  const assets = manifest({
    files: [entry(LOGO, "brand", unknown)],
    framework_placed: [entry("src-tauri/icons/icon.png", "icons", { required_by: "unknown" })],
    libraries: [{ kind: "icons", name: "lucide", used_for: "unknown", origin: "unknown", licence: "unknown", licence_note: "unknown", ai_generated: null }],
  });
  await withApp({ assets, files: { [LOGO]: null, "src-tauri/icons/icon.png": null } }, async (a) => {
    await a.run("compile");
    const c = a.readJson(COMPILED);
    const [logo, icon] = c.media;
    assert.deepEqual([logo.role, logo.source, logo.licence_note, icon.required_by], [null, null, null, null]);
    assert.deepEqual([c.libraries[0].licence_note, c.libraries[0].used_for, c.libraries[0].licence], [null, null, "unknown"]);
  });
});

test("the file is the same for the same input: no date, and no trace of the order the manifest was written in", async () => {
  const shuffled = app();
  const reverse = (o) => Object.fromEntries(Object.entries(o).reverse());
  shuffled.assets = { ...shuffled.assets, files: [...shuffled.assets.files].reverse().map(reverse), libraries: [...shuffled.assets.libraries].reverse(), excluded: [...shuffled.assets.excluded].reverse() };
  const texts = [];
  for (const x of [app(), shuffled]) {
    await withApp(x, async (a) => {
      await a.run("compile");
      texts.push(a.read(COMPILED));
    });
  }
  assert.equal(texts[0], texts[1]);
  assert.ok(texts[0].endsWith("}\n"));
  assert.doesNotMatch(JSON.parse(texts[0]).generated, /\d/);
});

test("compile --check fails when compiled.json is stale or missing, and says which file", async () => {
  await withApp(app(), async (a) => {
    await a.run("compile");
    const doc = a.readJson("design/assets.json");
    a.write("design/assets.json", { ...doc, title: "Other" });
    const stale = await a.run("compile", "--check");
    assert.equal(stale.code, 1);
    assert.equal(stale.text, "design-kit: drift in design/compiled.json (run `design-kit compile`)");
    await a.run("compile");
    assert.equal((await a.run("compile", "--check")).code, 0);

    // Git may check the file out with CRLF. That is no drift.
    const file = path.join(a.dir, COMPILED);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replaceAll("\n", "\r\n"));
    assert.equal((await a.run("compile", "--check")).code, 0);

    // A change of the studio manifest alone makes it stale too.
    a.write(STUDIO, { ...studio, slots: { ...studio.slots, "home.hero": { ...studio.slots["home.hero"], binding: { alt_text: "Another text" } } } });
    assert.equal((await a.run("compile", "--check")).code, 1);

    fs.rmSync(path.join(a.dir, COMPILED));
    const gone = await a.run("compile", "--check");
    assert.equal(gone.code, 1);
    assert.match(gone.text, /design\/compiled\.json does not exist \(run `design-kit compile`\)/);
  });
});

test("an app without a manifest still records its look, and says that its media is not recorded", async () => {
  await withApp({ source, assets: null }, async (a) => {
    assert.equal((await a.run("compile")).code, 0);
    const c = a.readJson(COMPILED);
    assert.deepEqual([c.media_recorded, c.title, c.framework, c.media, c.libraries, c.excluded], [false, null, null, [], [], []]);
    assert.deepEqual([c.look.parts[0].state, c.look.parts[0].stands_in], ["undecided", "the product's name as text"]);
    assert.deepEqual(c.look.typefaces.map((t) => [t.files, t.library]), [[[], null], [[], null]], "no font file, and it says so");
  });
});

test("a logo in use that nobody decided says so, and keeps its path", async () => {
  const base = app();
  await withApp({ ...base, assets: { ...base.assets, identity: { logo: LOGO, state: "in_use" } } }, async (a) => {
    await a.run("compile");
    assert.deepEqual(a.readJson(COMPILED).look.parts[0], { part: "logo", name: "Logo", state: "in_use", values: [LOGO], leaves: [], stands_in: "the logo in use today", reason: null });
  });
});

test("the logo's three answers reach the look", async () => {
  for (const [identity, state, stands_in, reason] of [
    [{ logo: "undecided", stands_in: "The name as text" }, "undecided", "The name as text", null],
    [{ logo: "none", reason: "A tool for developers." }, "none", null, "A tool for developers."],
  ]) {
    await withApp({ assets: manifest({ identity }) }, async (a) => {
      await a.run("compile");
      const logo = a.readJson(COMPILED).look.parts[0];
      assert.deepEqual([logo.state, logo.values, logo.stands_in, logo.reason], [state, [], stands_in, reason]);
    });
  }
});

test('"apps": "none": compile writes no compiled.json and says so; --check refuses one that is there', async () => {
  await withApp({ assets: { schema_version: 1, apps: "none", reason: "A library." } }, async (a) => {
    const r = await a.run("compile");
    assert.equal(r.code, 0);
    assert.match(r.text, /wrote no compiled\.json: design\/assets\.json says this repo has no app \(A library\.\)/);
    assert.ok(!fs.existsSync(path.join(a.dir, COMPILED)));
    assert.equal((await a.run("compile", "--check")).code, 0);
    a.write(COMPILED, "{}");
    const there = await a.run("compile", "--check");
    assert.equal(there.code, 1);
    assert.match(there.text, /design\/compiled\.json exists, and design\/assets\.json says this repo has no app/);
  });
});

test("compile refuses a manifest it cannot vouch for, and leaves every output as it was", async () => {
  for (const [what, over, words] of [
    ["a file without a hash", { assets: manifest({ files: [entry(LOGO, "brand", { sha256: undefined })] }) }, "missing-hash"],
    ["a path outside the app", { assets: manifest({ files: [entry("../.env.png", "images")] }) }, "outside-app"],
    ["a managed file that changed", { files: { ...app().files, [HERO]: bytesFor("x.webp", "changed") } }, "managed-disagrees"],
  ]) {
    await withApp(app(over), async (a) => {
      const r = await a.run("compile");
      assert.equal(r.code, 2, what);
      assert.ok(r.text.includes(words), r.text);
      assert.ok(!fs.existsSync(path.join(a.dir, COMPILED)) && !fs.existsSync(path.join(a.dir, "src/design")), what);
    });
  }
});

test("compile needs no git unless the manifest excludes files, whose number it counts", async () => {
  const noGit = (a) => fs.rmSync(path.join(a.repo, ".git"), { recursive: true });
  process.env.GIT_CEILING_DIRECTORIES = fs.realpathSync((await import("node:os")).tmpdir());
  try {
    const x = app();
    await withApp({ ...x, assets: { ...x.assets, excluded: [] } }, async (a) => {
      noGit(a);
      assert.equal((await a.run("compile")).code, 0);
    });
    await withApp(x, async (a) => {
      noGit(a);
      const r = await a.run("compile");
      assert.equal(r.code, 3, r.text);
    });
  } finally {
    delete process.env.GIT_CEILING_DIRECTORIES;
  }
});

test("status and diff read the source alone: a broken manifest does not stop them", async () => {
  await withApp({ source, assets: { schema_version: 9 } }, async (a) => {
    assert.equal((await a.run("status")).code, 0);
    assert.equal((await a.run("compile")).code, 2);
  });
});

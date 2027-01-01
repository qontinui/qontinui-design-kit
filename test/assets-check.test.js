// `assets check` on a real git repo: one app per row of the layout table, one failing app per rule, nested apps, and --base.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { bytesFor, entry, findingsOf, git, manifest, sha, withApp } from "./app.js";

const rules = (r) => findingsOf(r).map((f) => `${f.file} ${f.rule}`);
const LOGO = (root) => `${root}/brand/logo.svg`;

/** One app per row of the layout table: [kind, framework, media root, config files, what the framework places]. */
const APPS = [
  ["Next.js", "next", "public/media", { "next.config.mjs": "export default {};\n", "src/app/icon1.png": null, "src/app/favicon.ico": null }, ["src/app/favicon.ico", "src/app/icon1.png"]],
  ["Vite", "vite", "public/media", { "vite.config.ts": "export default {};\n", "src-tauri/icons/icon.icns": null }, ["src-tauri/icons/icon.icns"]],
  ["Expo", "expo", "assets/media", { "app.json": { expo: { icon: "./assets/icon.png" } }, "assets/icon.png": null }, ["assets/icon.png"]],
  ["Docusaurus", "docusaurus", "static/media", { "docusaurus.config.js": "module.exports = {};\n" }, []],
  ["a static site without a build", "static", "media", { "index.html": "<!doctype html>\n" }, []],
  ["a browser extension", "browser-extension", "src/media", { "manifest.json": { manifest_version: 3, icons: { 16: "icons/icon-16.png" } }, "src/icons/icon-16.png": null }, ["src/icons/icon-16.png"]],
  ["a Tauri window with plain HTML", "tauri-html", "src-frontend/media", { "tauri.conf.json": { build: { frontendDist: "src-frontend" }, bundle: { icon: ["icons/32x32.png"] } }, "src-frontend/index.html": "<!doctype html>\n", "icons/32x32.png": null }, ["icons/32x32.png"]],
  ["a render package", "render-package", "assets/media", { "package.json": { name: "scenes" } }, []],
];

for (const [kind, framework, mediaRoot, files, placed] of APPS) {
  test(`${kind}: its media root is ${mediaRoot}/, and init, sync, check and compile agree on it`, async () => {
    const brand = LOGO(mediaRoot);
    await withApp({ assets: null, files: { ...files, [brand]: null, [`${mediaRoot}/fonts/inter/Inter.woff2`]: null, "design/sources/brand/logo.svg": "<svg/>" } }, async (app) => {
      // A render package has no config file of its own, so the person names it.
      const named = framework === "render-package" ? ["--framework", framework] : [];
      if (named.length > 0) {
        const unnamed = await app.run("assets", "init");
        assert.equal(unnamed.code, 2);
        assert.match(unnamed.text, /no-framework: .*--framework/);
      }
      const init = await app.run("assets", "init", ...named, "--title", "Shop");
      assert.equal(init.code, 0, init.text);
      const doc = app.readJson("design/assets.json");
      assert.equal(doc.framework, framework);
      assert.equal(doc.title, "Shop");
      assert.deepEqual(doc.framework_placed.map((f) => f.path), placed);
      assert.deepEqual(doc.files.map((f) => f.path).sort(), [brand, `${mediaRoot}/fonts/inter/Inter.woff2`, "design/sources/brand/logo.svg"].sort());

      const check = await app.run("assets", "check");
      assert.equal(check.code, 0, check.text);
      const sync = await app.run("assets", "sync");
      assert.match(sync.text, /0 updated, 0 findings/);
      assert.equal(sync.code, 0);

      // The same picture one folder off is refused, and the finding names the folder of this kind of app.
      fs.mkdirSync(path.join(app.dir, "elsewhere"));
      git(app.repo, "mv", brand, "elsewhere/logo.svg");
      app.write("design/assets.json", { ...doc, files: doc.files.map((f) => (f.path === brand ? { ...f, path: "elsewhere/logo.svg" } : f)) });
      const moved = await app.run("assets", "check");
      assert.equal(moved.code, 1);
      assert.deepEqual(rules(moved), ["elsewhere/logo.svg outside-folder"]);
      assert.ok(findingsOf(moved)[0].message.includes(`not in ${mediaRoot}/brand/`), moved.text);
    });
  });
}

const A = "public/media/images/a.png";
const good = () => ({ files: { [A]: null }, assets: manifest({ files: [entry(A, "images")] }) });
const STUDIO = "public/image-slots/studio-manifest.json";
const studio = (slots) => ({ version: 1, generated_by: "qontinui-studio", slots });
const slot = (name, buf = bytesFor(`public/image-slots/${name}`)) => ({ files: { webp: name }, sha256: { webp: sha(buf) }, ai_generated: true, binding: { alt_text: "A path" } });
const managedApp = (over = {}) => ({
  files: { "public/image-slots/hero.webp": null, [STUDIO]: studio({ "home.hero": slot("hero.webp") }), ...over },
  assets: manifest({ managed_elsewhere: [{ directory: "public/image-slots", manifest: STUDIO, format: "qontinui-studio" }] }),
});

test("an app whose manifest is right passes, with its notes and no finding", async () => {
  await withApp(good(), async (app) => {
    const r = await app.run("assets", "check");
    assert.equal(r.code, 0, r.text);
    assert.deepEqual(r.lines, [`note: ${A}: no tracked file of this app mentions its name. It may be unused, or its path may be built at run time.`, "design-kit assets check: 1 media file, 0 findings"]);
  });
  await withApp(managedApp(), async (app) => assert.equal((await app.run("assets", "check")).code, 0));
});

/** One failing app per rule: [what, app, findings as "file rule", words of the message]. `after` changes the app once it is committed. */
const FAILING = [
  ["a tracked media file that is not declared", { files: { [A]: null, "src/new.webp": null }, assets: good().assets }, ["src/new.webp undeclared-file"], "has no entry for this picture"],
  ["no manifest at all", { files: { [A]: null }, assets: null }, ["design/assets.json missing-manifest"], "git tracks 1 media file here. Run `design-kit assets init`"],
  ["a shipped file outside its category folder", { files: { "public/media/icons/a.png": null }, assets: manifest({ files: [entry("public/media/icons/a.png", "images")] }) }, ["public/media/icons/a.png outside-folder"], "its category is images, and it is not in public/media/images/"],
  ["a declared file that is missing", { files: {}, assets: good().assets }, [`${A} missing-file`], "declares it, and it does not exist"],
  ["a declared file git does not track", { ...good(), after: (app) => git(app.repo, "rm", "-q", "--cached", A) }, [`${A} missing-file`], "git does not track it"],
  ["a hash that differs", { ...good(), after: (app) => app.write(A, bytesFor(A, "another picture")) }, [`${A} hash-differs`], "its content changed since"],
  ["a size that differs", { files: { [A]: null }, assets: manifest({ files: [entry(A, "images", { bytes: 1 })] }) }, [`${A} size-differs`], "says 1. Run `design-kit assets sync`"],
  ["content that is not what the name says", { files: { [A]: "SECRET=1\n" }, assets: manifest({ files: [entry(A, "images", { sha256: sha(Buffer.from("SECRET=1\n")), bytes: 9 })] }) }, [`${A} wrong-content`], "its content is not what its name says"],
  ["a Git LFS pointer", { files: { [A]: "version https://git-lfs.github.com/spec/v1\noid sha256:0\nsize 1\n" }, assets: good().assets }, [`${A} wrong-content`], "Git LFS pointer"],
  ["a link in place of a file", { ...good(), after: (app) => (fs.rmSync(path.join(app.dir, A)), fs.symlinkSync("../../../../secret", path.join(app.dir, A)), app.add(), app.write("../secret", "x")) }, [`${A} symlink`], "it is a link, not a file"],
  ["a licence text that is not there", { files: { [A]: null }, assets: manifest({ files: [entry(A, "images", { licence_file: "public/media/images/LICENCE.txt" })] }) }, [`${A} missing-licence-file`], "names the licence text"],
  ["an exclusion that hides a shipped file", { files: { [A]: null }, assets: manifest({ excluded: [{ glob: "public/**", reason: "test_fixture" }] }) }, [`${A} excluded-but-ships`], "everything in public/media/ ships"],
  ["another manifest's hash that differs", managedApp({ "public/image-slots/hero.webp": bytesFor("x.webp", "changed") }), ["public/image-slots/hero.webp managed-disagrees"], "differs from the sha256"],
  ["a file another manifest names and nobody has", managedApp({ [STUDIO]: studio({ "home.hero": slot("hero.webp"), "home.foot": slot("foot.webp") }) }), ["public/image-slots/foot.webp managed-disagrees"], "does not exist"],
  ["a file in another manifest's directory that it does not name", managedApp({ "public/image-slots/stray.png": null }), ["public/image-slots/stray.png managed-disagrees"], "does not name this file"],
  ["another manifest that names a path outside its directory", managedApp({ [STUDIO]: studio({ "home.hero": slot("hero.webp"), x: { ...slot("../../.env.png"), sha256: { webp: "0".repeat(64) } } }) }), [`${STUDIO} managed-disagrees`], "not the plain name of a media file"],
  ["a file another manifest names and git does not track", { ...managedApp(), after: (app) => git(app.repo, "rm", "-q", "--cached", "public/image-slots/hero.webp") }, ["public/image-slots/hero.webp managed-disagrees"], "git does not track it"],
  ["a link in another manifest's directory", { ...managedApp(), after: (app) => (fs.renameSync(path.join(app.dir, "public/image-slots/hero.webp"), path.join(app.dir, "hero")), fs.symlinkSync("../../hero", path.join(app.dir, "public/image-slots/hero.webp")), app.add()) }, ["public/image-slots/hero.webp managed-disagrees"], "it is a link, not a file"],
  ["another manifest of an unknown writer", managedApp({ [STUDIO]: { slots: {} } }), [`${STUDIO} managed-disagrees`, "public/image-slots/hero.webp managed-disagrees"], "is not a qontinui-studio manifest"],
  ["another manifest that is gone", { ...managedApp(), after: (app) => git(app.repo, "rm", "-q", STUDIO) }, [`${STUDIO} managed-disagrees`, "public/image-slots/hero.webp managed-disagrees"], "cannot be read"],
];

for (const [what, app, expected, words] of FAILING) {
  test(`check fails on ${what}`, async () => {
    await withApp(app, async (a) => {
      app.after?.(a);
      const r = await a.run("assets", "check");
      assert.equal(r.code, 1, r.text);
      assert.deepEqual(rules(r).sort(), [...expected].sort());
      assert.ok(findingsOf(r).some((f) => f.message.includes(words)), r.text);
    });
  });
}

test("a refused manifest exits 2 and prints one line per finding", async () => {
  await withApp({ files: { [A]: null }, assets: manifest({ files: [entry("../x.png", "images")] }) }, async (app) => {
    const r = await app.run("assets", "check");
    assert.equal(r.code, 2);
    assert.match(r.lines[0], /^design\/assets\.json: outside-app: files\[0\] names "\.\.\/x\.png"/);
  });
});

test("an animation is media inside a video folder, and nowhere else", async () => {
  const anim = "public/media/video/spin.json";
  const files = { [anim]: null, "public/media/video/notes.json": '{"not":"an animation"}', "src/locales/en.json": null, "design/sources/video/draft.json": null };
  await withApp({ files }, async (app) => {
    assert.deepEqual(rules(await app.run("assets", "check")), ["design/sources/video/draft.json undeclared-file", `${anim} undeclared-file`]);
  });
});

test("build output is never counted: the list comes from git", async () => {
  await withApp({ ...good(), files: { [A]: null, ".gitignore": "dist/\n" } }, async (app) => {
    app.write("dist/a.png");
    assert.equal((await app.run("assets", "check")).code, 0);
  });
});

test("a tree git cannot list is UNKNOWN, never clean", async () => {
  await withApp(good(), async (app) => {
    fs.rmSync(path.join(app.repo, ".git"), { recursive: true });
    // Below a directory that is no repo, whatever holds the temp directory.
    process.env.GIT_CEILING_DIRECTORIES = path.dirname(app.repo);
    try {
      const r = await app.run("assets", "check");
      assert.equal(r.code, 3, r.text);
      assert.match(r.text, /unknown\(no-file-list\)/);
    } finally {
      delete process.env.GIT_CEILING_DIRECTORIES;
    }
  });
});

// ── a nested app root

test("the files of a nested app are not the parent's, and the parent may not declare them", async () => {
  const nested = { "packages/ext/design/language.dtcg.json": "{}", "packages/ext/src/media/images/b.png": null };
  await withApp({ files: { [A]: null, ...nested }, assets: good().assets }, async (app) => {
    const r = await app.run("assets", "check");
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /: 1 media file, 0 findings/);

    const b = "packages/ext/src/media/images/b.png";
    app.write("design/assets.json", manifest({ files: [entry(A, "images"), entry(b, "images")] }));
    const claimed = await app.run("assets", "check");
    assert.deepEqual(rules(claimed), [`${b} in-nested-app`]);
    assert.match(claimed.text, /belongs to the app in packages\/ext\//);
  });
});

test("a nested root is found by each of its three files, and a design folder without one is not a root", async () => {
  for (const [file, isRoot] of [["language.dtcg.json", true], ["assets.json", true], ["compiled.json", true], ["notes.md", false]]) {
    await withApp({ files: { [A]: null, [`sub/design/${file}`]: "{}", "sub/b.png": null }, assets: good().assets }, async (app) => {
      assert.deepEqual(rules(await app.run("assets", "check")), isRoot ? [] : ["sub/b.png undeclared-file"], file);
    });
  }
});

test("an app in a subdirectory reads its own files only, by paths from its own root", async () => {
  await withApp({ ...good(), root: "frontend", outside: { "docs/shot.png": null } }, async (app) => {
    const r = await app.run("assets", "check", "--base", "HEAD");
    assert.equal(r.code, 0, r.text);
  });
});

// ── a repo without an app

test('"apps": "none" passes whatever the repo holds, and says why', async () => {
  await withApp({ files: { "test/fixtures/app/design/language.dtcg.json": "{}", "x.png": null }, assets: { schema_version: 1, apps: "none", reason: "A library." } }, async (app) => {
    const r = await app.run("assets", "check");
    assert.equal(r.code, 0);
    assert.equal(r.text, "design-kit assets check: this repo has no app (A library.); nothing to check");
    assert.equal((await app.run("assets", "sync")).code, 0);
  });
});

test("this repo's own manifest says it has no app", async () => {
  const { main } = await import("../dist/cli.js");
  const { ROOT } = await import("./helpers.js");
  const lines = [];
  assert.equal(await main(["assets", "check", "--root", ROOT], (s) => lines.push(s)), 0);
  assert.match(lines.join("\n"), /this repo has no app/);
});

// ── --base

const UNKNOWN_FACTS = { origin: "unknown", licence: "unknown", ai_generated: null };

test("the first adoption does not fail itself: files older than the manifest may be unknown", async () => {
  await withApp({ files: { [A]: null }, assets: null }, async (app) => {
    app.write("design/assets.json", manifest({ files: [entry(A, "images", UNKNOWN_FACTS)] }));
    app.add();
    const r = await app.run("assets", "check", "--base", "HEAD");
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /note: 1 file has an origin, a licence or an AI mark that is not known\./);
    assert.match(r.text, /new files judged against HEAD/);
  });
});

test("a new file whose rights are not known is refused, and accepted once they are written", async () => {
  await withApp(good(), async (app) => {
    const b = "public/media/images/b.png";
    app.write(b);
    const files = (over) => manifest({ files: [entry(A, "images"), entry(b, "images", over)] });
    app.write("design/assets.json", files(UNKNOWN_FACTS));
    app.add();
    assert.equal((await app.run("assets", "check")).code, 0, "without a base nothing is new");
    const r = await app.run("assets", "check", "--base", "HEAD");
    assert.equal(r.code, 1);
    assert.deepEqual(rules(r), [`${b} new-file-not-known`]);
    assert.match(r.text, /its origin, licence, ai_generated are not known/);
    // Each of the three alone is enough.
    for (const [k, v] of Object.entries(UNKNOWN_FACTS)) {
      app.write("design/assets.json", files({ [k]: v }));
      const single = await app.run("assets", "check", "--base", "HEAD");
      assert.deepEqual(rules(single), [`${b} new-file-not-known`], k);
      assert.ok(single.text.includes(`its ${k} is not known`), single.text);
    }
    app.write("design/assets.json", files({}));
    assert.equal((await app.run("assets", "check", "--base", "HEAD")).code, 0);
  });
});

test("a file a framework places is judged like any other", async () => {
  await withApp(good(), async (app) => {
    app.write("src-tauri/icons/i.png");
    app.write("design/assets.json", manifest({ files: [entry(A, "images")], framework_placed: [entry("src-tauri/icons/i.png", "icons", { ...UNKNOWN_FACTS, required_by: "Tauri reads it here." })] }));
    app.add();
    assert.deepEqual(rules(await app.run("assets", "check", "--base", "HEAD")), ["src-tauri/icons/i.png new-file-not-known"]);
  });
});

test("a moved file with the same content is not new, from inside the app or from elsewhere in the repo", async () => {
  await withApp({ root: "web", files: { "public/old.png": null }, outside: { "shared/logo.png": null }, assets: null }, async (app) => {
    const [a, b] = ["public/media/images/old.png", "public/media/images/logo.png"];
    fs.mkdirSync(path.join(app.dir, "public/media/images"), { recursive: true });
    git(app.repo, "mv", "web/public/old.png", `web/${a}`);
    git(app.repo, "mv", "shared/logo.png", `web/${b}`);
    const buf = (from) => ({ ...UNKNOWN_FACTS, sha256: sha(bytesFor(from)), bytes: bytesFor(from).length });
    app.write("design/assets.json", manifest({ files: [entry(a, "images", buf("public/old.png")), entry(b, "images", buf("shared/logo.png"))] }));
    app.add();
    const r = await app.run("assets", "check", "--base", "HEAD");
    assert.equal(r.code, 0, r.text);
  });
});

test("a file changed in place keeps its path and is not new", async () => {
  await withApp({ files: { [A]: null }, assets: manifest({ files: [entry(A, "images", UNKNOWN_FACTS)] }) }, async (app) => {
    app.write(A, bytesFor(A, "retouched"));
    await app.run("assets", "sync");
    assert.equal((await app.run("assets", "check", "--base", "HEAD")).code, 0);
  });
});

test("a base that cannot be resolved exits 3, with findings or without", async () => {
  await withApp(good(), async (app) => {
    const r = await app.run("assets", "check", "--base", "origin/main");
    assert.equal(r.code, 3, r.text);
    assert.match(r.text, /unknown\(base-not-resolved\): --base origin\/main cannot be read.*git fetch --no-tags --depth=1/s);
    app.write("src/new.png");
    app.add();
    assert.equal((await app.run("assets", "check", "--base", "0".repeat(40))).code, 3);
  });
});

test("the CI step of the README works in a shallow checkout: the base is unresolved until it is fetched", async () => {
  await withApp(good(), async (app) => {
    app.write("src/x.ts", "1\n");
    app.add();
    git(app.repo, "commit", "-q", "-m", "second");
    const clone = path.join(app.repo, "..", path.basename(app.repo) + "-clone");
    try {
      git(app.repo, "checkout", "-q", "-b", "feature");
      git(app.repo, "clone", "-q", "--depth=1", "--branch", "feature", `file://${app.repo}`, clone);
      const { main } = await import("../dist/cli.js");
      const check = () => main(["assets", "check", "--base", "origin/main", "--root", clone], () => {});
      assert.equal(await check(), 3);
      git(clone, "fetch", "-q", "--no-tags", "--depth=1", "origin", "+refs/heads/main:refs/remotes/origin/main");
      assert.equal(await check(), 0);
    } finally {
      fs.rmSync(clone, { recursive: true, force: true });
    }
  });
});

// ── init and sync

test("init states what the tree shows, and unknown for the rest", async () => {
  const files = {
    "next.config.mjs": "export default {};\n",
    "public/q-logo.png": null,
    "public/hero.webp": null,
    "public/inter.woff2": null,
    "public/image-slots/hero.webp": null,
    [STUDIO]: studio({ "home.hero": slot("hero.webp") }),
    "test-fixtures/image-slots/x.webp": null,
    "test-fixtures/image-slots/studio-manifest.json": studio({}),
    "tests/golden/__goldens__/a.png": null,
  };
  await withApp({ files, assets: null }, async (app) => {
    const r = await app.run("assets", "init");
    assert.equal(r.code, 0, r.text);
    const doc = app.readJson("design/assets.json");
    assert.equal(doc.title, "unknown");
    assert.deepEqual(doc.identity, { logo: "undecided", stands_in: "The product's name as text" });
    assert.deepEqual(doc.files.map((f) => [f.path, f.category]), [["public/hero.webp", "images"], ["public/inter.woff2", "fonts"], ["public/q-logo.png", "brand"]]);
    assert.deepEqual(doc.files[2], {
      path: "public/q-logo.png", category: "brand", title: "Q logo", used_for: "unknown", alt: "unknown",
      sha256: sha(bytesFor("public/q-logo.png")), bytes: bytesFor("public/q-logo.png").length, origin: "unknown", licence: "unknown", ai_generated: null,
    });
    assert.equal(doc.files[1].family, "unknown");
    assert.deepEqual(doc.managed_elsewhere, [{ directory: "public/image-slots", manifest: STUDIO, format: "qontinui-studio" }]);
    assert.deepEqual(doc.excluded, [{ glob: "test-fixtures/**", reason: "test_fixture" }, { glob: "tests/golden/**", reason: "golden_frame" }]);
    assert.deepEqual(doc.libraries, []);
    assert.match(r.text, /to write: title/);
    // It never writes over what a person wrote.
    const before = app.read("design/assets.json");
    const again = await app.run("assets", "init");
    assert.equal(again.code, 2);
    assert.match(again.text, /already-there/);
    assert.equal(app.read("design/assets.json"), before);
  });
});

test("sync fills hashes and sizes, keeps every other word, and names a file that is gone", async () => {
  const bare = (p) => entry(p, "images", { sha256: undefined, bytes: undefined });
  const assets = { $comment: "keep", ...manifest({ files: [{ $comment: "why", ...bare(A) }, bare("public/media/images/gone.png")] }) };
  await withApp({ files: { [A]: null }, assets }, async (app) => {
    const r = await app.run("assets", "sync");
    assert.equal(r.code, 1);
    assert.deepEqual(rules(r), ["public/media/images/gone.png missing-file"]);
    const doc = app.readJson("design/assets.json");
    assert.equal(doc.$comment, "keep");
    assert.deepEqual(doc.files[0], { $comment: "why", ...entry(A, "images") });
    assert.deepEqual(Object.keys(doc.files[0]).slice(0, 7), ["$comment", "path", "category", "title", "used_for", "alt", "sha256"]);
    assert.ok(!("sha256" in doc.files[1]));
    const before = app.read("design/assets.json");
    await app.run("assets", "sync");
    assert.equal(app.read("design/assets.json"), before, "a second sync writes nothing");
  });
  await withApp({ assets: null }, async (app) => assert.equal((await app.run("assets", "sync")).code, 1));
});

// ── misuse

test("a word or an option the command does not take is refused, and nothing is written", async () => {
  await withApp({ files: { "index.html": "x" }, assets: null }, async (app) => {
    for (const [argv, words] of [
      [["assets"], "assets needs one of init, sync, check"],
      [["assets", "chekc"], "not chekc"],
      [["assets", "check", "extra"], "design-kit"],
      [["assets", "sync", "--base", "main"], "--base does not apply to assets sync"],
      [["assets", "init", "--base", "main"], "--base does not apply to assets init"],
      [["assets", "check", "--title", "X"], "apply to assets init only"],
      [["compile", "--framework", "next"], "apply to assets init only"],
      [["assets", "sync", "--check"], "assets takes no --check"],
      [["assets", "init", "--framework", "react"], "--framework react is not known"],
      [["assets", "check", "--base", "--output=x"], ""],
      [["assets", "check", "--base", ""], "--base needs a value"],
    ]) {
      const r = await app.run(...argv);
      assert.equal(r.code, 2, argv.join(" "));
      assert.ok(r.text.includes(words), `${argv.join(" ")}: ${r.text}`);
    }
    assert.ok(!fs.existsSync(path.join(app.dir, "design/assets.json")));
  });
});

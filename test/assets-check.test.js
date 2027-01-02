// `assets check` on a real git repo: one app per row of the layout table, one failing app per rule, nested apps, and --base.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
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
  ["a declared file deleted from disk and still tracked", { ...good(), after: (app) => fs.rmSync(path.join(app.dir, A)) }, [`${A} missing-file`], "declares it, and it does not exist"],
  ["a declared path that is a directory", { files: { [`${A}/x.txt`]: "x" }, assets: good().assets }, [`${A} missing-file`], "it is a directory"],
  ["a media file whose extension is in capitals", { files: { "src/LOGO.PNG": null, "src/Photo.Jpeg": null } }, ["src/LOGO.PNG undeclared-file", "src/Photo.Jpeg undeclared-file"], "has no entry for this picture"],
  ["a media file with a space in its name", { files: { "src/my logo: new.png": null } }, ["src/my logo: new.png undeclared-file"], "has no entry for this picture"],
  ["a file name with a line break, in one line", { files: { "src/a\nb.png": null } }, ["src/a\\x0ab.png undeclared-file"], "has no entry for this picture"],
  ["a hash that differs", { ...good(), after: (app) => app.write(A, bytesFor(A, "another picture")) }, [`${A} hash-differs`], "its content changed since"],
  ["a size that differs", { files: { [A]: null }, assets: manifest({ files: [entry(A, "images", { bytes: 1 })] }) }, [`${A} size-differs`], "says 1. Run `design-kit assets sync`"],
  ["content that is not what the name says", { files: { [A]: "SECRET=1\n" }, assets: manifest({ files: [entry(A, "images", { sha256: sha(Buffer.from("SECRET=1\n")), bytes: 9 })] }) }, [`${A} wrong-content`], "its content is not what its name says"],
  ["a Git LFS pointer", { files: { [A]: "version https://git-lfs.github.com/spec/v1\noid sha256:0\nsize 1\n" }, assets: good().assets }, [`${A} wrong-content`], "Git LFS pointer"],
  ["a link in place of a file", { ...good(), after: (app) => (fs.rmSync(path.join(app.dir, A)), fs.symlinkSync("../../../../secret", path.join(app.dir, A)), app.add(), app.write("../secret", "x")) }, [`${A} symlink`], "it is a link, not a file"],
  ["a link that leads nowhere in place of a file", { assets: good().assets, after: (app) => (link(app, A, "gone.png"), app.add()) }, [`${A} symlink`], "it is a link, not a file"],
  ["a licence text that is a link out of the repo", { files: { [A]: null }, assets: manifest({ files: [entry(A, "images", { licence_file: "public/media/LICENCE" })] }), after: (app) => (link(app, "public/media/LICENCE", "/etc/passwd"), app.add()) }, [`${A} missing-licence-file`], "which is a link"],
  ["a licence text that is a link inside the app", { files: { [A]: null, "LICENCE": "own\n" }, assets: manifest({ files: [entry(A, "images", { licence_file: "public/media/LICENCE" })] }), after: (app) => (link(app, "public/media/LICENCE", "../../LICENCE"), app.add()) }, [`${A} missing-licence-file`], "which is a link"],
  ["a licence text git does not track", { files: { [A]: null }, assets: manifest({ files: [entry(A, "images", { licence_file: "LICENCE" })] }), after: (app) => app.write("LICENCE", "own\n") }, [`${A} missing-licence-file`], "git does not track"],
  ["a licence text that is not there", { files: { [A]: null }, assets: manifest({ files: [entry(A, "images", { licence_file: "public/media/images/LICENCE.txt" })] }) }, [`${A} missing-licence-file`], "names the licence text"],
  ["an exclusion that hides a shipped file", { files: { [A]: null }, assets: manifest({ excluded: [{ glob: "public/**", reason: "test_fixture" }] }) }, [`${A} excluded-but-ships`], "everything in public/media/ ships"],
  ["another manifest's hash that differs", managedApp({ "public/image-slots/hero.webp": bytesFor("x.webp", "changed") }), ["public/image-slots/hero.webp managed-disagrees"], "differs from the sha256"],
  ["a file another manifest names and nobody has", managedApp({ [STUDIO]: studio({ "home.hero": slot("hero.webp"), "home.foot": slot("foot.webp") }) }), ["public/image-slots/foot.webp managed-disagrees"], "does not exist"],
  ["a file in another manifest's directory that it does not name", managedApp({ "public/image-slots/stray.png": null }), ["public/image-slots/stray.png managed-disagrees"], "does not name this file"],
  ["another manifest that names a path outside its directory", managedApp({ [STUDIO]: studio({ "home.hero": slot("hero.webp"), x: { ...slot("../../.env.png"), sha256: { webp: "0".repeat(64) } } }) }), [`${STUDIO} managed-disagrees`], "not the plain name of a media file"],
  ["a file another manifest names and git does not track", { ...managedApp(), after: (app) => git(app.repo, "rm", "-q", "--cached", "public/image-slots/hero.webp") }, ["public/image-slots/hero.webp managed-disagrees"], "git does not track it"],
  ["a link in another manifest's directory", { ...managedApp(), after: (app) => (fs.renameSync(path.join(app.dir, "public/image-slots/hero.webp"), path.join(app.dir, "hero")), fs.symlinkSync("../../hero", path.join(app.dir, "public/image-slots/hero.webp")), app.add()) }, ["public/image-slots/hero.webp managed-disagrees"], "it is a link, or lies behind one"],
  ["another manifest that names a file twice", managedApp({ [STUDIO]: studio({ "home.hero": slot("hero.webp"), "home.copy": slot("hero.webp") }) }), ["public/image-slots/hero.webp managed-disagrees"], "names this file twice"],
  ["another manifest without a file's sha256", managedApp({ [STUDIO]: studio({ "home.hero": { ...slot("hero.webp"), sha256: {} } }) }), ["public/image-slots/hero.webp managed-disagrees"], "has no sha256 for it"],
  ["another manifest's file with the wrong content", managedApp({ "public/image-slots/hero.webp": "SECRET=1\n", [STUDIO]: studio({ "home.hero": slot("hero.webp", Buffer.from("SECRET=1\n")) }) }), ["public/image-slots/hero.webp managed-disagrees"], "its content is not what its name says"],
  ["another manifest that is a link", { ...managedApp(), after: (app) => (fs.renameSync(path.join(app.dir, STUDIO), path.join(app.dir, "real.json")), link(app, STUDIO, "../../real.json"), app.add()) }, [`${STUDIO} managed-disagrees`, "public/image-slots/hero.webp managed-disagrees"], "is a link, or lies behind one"],
  ["another manifest git does not track", { ...managedApp(), after: (app) => git(app.repo, "rm", "-q", "--cached", STUDIO) }, [`${STUDIO} managed-disagrees`], "git does not track it"],
  ["another manifest of an unknown writer", managedApp({ [STUDIO]: { slots: {} } }), [`${STUDIO} managed-disagrees`, "public/image-slots/hero.webp managed-disagrees"], "is not a qontinui-studio manifest"],
  ["another manifest that is gone", { ...managedApp(), after: (app) => git(app.repo, "rm", "-q", STUDIO) }, [`${STUDIO} managed-disagrees`, "public/image-slots/hero.webp managed-disagrees"], "cannot be read"],
];

/** Put a link at `rel`, and the directories above it. */
function link(app, rel, target) {
  const abs = path.join(app.dir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.rmSync(abs, { force: true });
  fs.symlinkSync(target, abs);
}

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

test("a tracked file deleted from disk is on its way out: it needs no entry", async () => {
  await withApp({ files: { [A]: null, "src/old.png": null }, assets: good().assets }, async (app) => {
    fs.rmSync(path.join(app.dir, "src/old.png"));
    const r = await app.run("assets", "check");
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /: 1 media file, 0 findings/);
  });
});

test("so is a file whose folder became a file", async () => {
  await withApp({ files: { [A]: null, "src/old/a.png": null }, assets: good().assets }, async (app) => {
    fs.rmSync(path.join(app.dir, "src/old"), { recursive: true });
    app.write("src/old", "x");
    const r = await app.run("assets", "check");
    assert.equal(r.code, 0, r.text);
  });
});

/** Leave `files` out of the working tree, as a sparse checkout does. */
function leaveOut(app, ...files) {
  git(app.repo, "update-index", "--skip-worktree", ...files);
  for (const f of files) fs.rmSync(path.join(app.repo, f));
}

test("a tracked file a sparse checkout left out was not read: UNKNOWN, with its name", async () => {
  const assets = { ...good().assets, excluded: [{ glob: "test/**", reason: "test_fixture" }] };
  await withApp({ files: { [A]: null, "docs/b.png": null, "docs/c.txt": "x" }, assets }, async (app) => {
    leaveOut(app, "docs/b.png");
    const r = await app.run("assets", "check");
    assert.equal(r.code, 3, r.text);
    assert.match(r.text, /unknown\(file-not-read\): git tracks docs\/b\.png\. It cannot be read here/);
    assert.equal((await app.run("compile")).code, 3, "compile counts the excluded files from the same list");
    leaveOut(app, "docs/c.txt");
    assert.match((await app.run("assets", "check")).text, /git tracks docs\/b\.png and 1 more\. They cannot be read/);
  });
  await withApp({ files: { "docs/b.png": null }, assets: null }, async (app) => {
    leaveOut(app, "docs/b.png");
    assert.equal((await app.run("assets", "init", "--framework", "vite")).code, 3);
    assert.ok(!fs.existsSync(path.join(app.dir, "design/assets.json")), "init writes no manifest that misses a file");
  });
});

const NO_MODES = (process.platform === "win32" || process.getuid?.() === 0) && "this user can read every folder";
test("a tracked file in a folder that cannot be opened was not deleted: UNKNOWN, with its name", { skip: NO_MODES }, async () => {
  const closed = async (opts, dir, fn) =>
    withApp(opts, async (app) => {
      fs.chmodSync(path.join(app.repo, dir), 0o000);
      try {
        await fn(app);
      } finally {
        fs.chmodSync(path.join(app.repo, dir), 0o755);
      }
    });
  const assets = { ...good().assets, excluded: [{ glob: "test/**", reason: "test_fixture" }] };
  await closed({ files: { [A]: null, "docs/pics/evil.png": null }, assets }, "docs/pics", async (app) => {
    for (const command of [["assets", "check"], ["compile"]]) {
      const r = await app.run(...command);
      assert.equal(r.code, 3, r.text);
      assert.match(r.text, /unknown\(file-not-read\): git tracks docs\/pics\/evil\.png\. /);
    }
  });
  await closed({ files: { "docs/pics/evil.png": null }, assets: null }, "docs/pics", async (app) => assert.equal((await app.run("assets", "init", "--framework", "vite")).code, 3));
  // Behind a link it is the note, as for every other file there that cannot be read.
  await withApp({ root: "web", outside: { "shared/pics/deep/evil.png": null } }, async (app) => {
    link(app, "src/pics", "../../shared/pics");
    app.add();
    fs.chmodSync(path.join(app.repo, "shared/pics/deep"), 0o000);
    try {
      assert.match((await app.run("assets", "check")).text, /note: src\/pics is a link to a directory, and a part of it cannot be read/);
    } finally {
      fs.chmodSync(path.join(app.repo, "shared/pics/deep"), 0o755);
    }
  });
});

test("a tracked file whose name is not UTF-8 was not read: UNKNOWN", { skip: process.platform !== "linux" && "only Linux keeps such a name" }, async () => {
  await withApp(good(), async (app) => {
    fs.writeFileSync(Buffer.concat([Buffer.from(`${app.dir}/caf`), Buffer.from([0xe9]), Buffer.from(".png")]), bytesFor("x.png"));
    app.add();
    const r = await app.run("assets", "check");
    assert.equal(r.code, 3, r.text);
    assert.match(r.text, /git tracks caf\ufffd\.png/);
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

test("a tree git tracks nothing of is UNKNOWN, never clean", async () => {
  await withApp(good(), async (app) => {
    git(app.repo, "rm", "-r", "-q", "--cached", ".");
    const r = await app.run("assets", "check");
    assert.equal(r.code, 3, r.text);
    assert.match(r.text, /unknown\(no-file-list\): git tracks no file in /);
  });
});

test("what a linked manifest holds is never printed", async () => {
  await withApp({ ...managedApp(), outside: {} }, async (app) => {
    app.write("secret.txt", "TOPSECRET=1\n");
    link(app, STUDIO, "../../secret.txt");
    app.add();
    const r = await app.run("assets", "check");
    assert.equal(r.code, 1);
    assert.doesNotMatch(r.text, /TOPSECRET/);
    assert.equal((await app.run("compile")).code, 2, "compile does not read it either");
  });
});

test("tauri-html without a directory for its HTML has no media root, and the finding says what to set", async () => {
  const tauri = manifest({ framework: "tauri-html" });
  for (const [files, file, words] of [
    [{}, "src-tauri/tauri.conf.json", "there is no such file"],
    [{ "tauri.conf.json": { build: { frontendDist: "http://localhost:1420" } } }, "tauri.conf.json", "names no directory inside the app"],
    [{ "tauri.conf.json": { build: { frontendDist: "../elsewhere" } } }, "tauri.conf.json", "names no directory inside the app"],
  ]) {
    await withApp({ files, assets: tauri }, async (app) => {
      const r = await app.run("assets", "check");
      assert.equal(r.code, 2, r.text);
      assert.deepEqual(rules(r), [`${file} no-media-root`]);
      assert.ok(r.text.includes(words), r.text);
    });
  }
});

test("in an exclusion, ? is one character and * stays inside one folder", async () => {
  const files = { "shots/a1.png": null, "shots/a12.png": null, "shots/a/.png.png": null, "golden/b.png": null, "golden/deep/c.png": null };
  const assets = manifest({ excluded: [{ glob: "shots/a?.png", reason: "documentation_screenshot" }, { glob: "golden/*.png", reason: "golden_frame" }] });
  await withApp({ files, assets }, async (app) => {
    assert.deepEqual(rules(await app.run("assets", "check")).sort(), ["golden/deep/c.png undeclared-file", "shots/a/.png.png undeclared-file", "shots/a12.png undeclared-file"]);
  });
});

// ── pages that another tool publishes

const page = (glob = "public/*/**") => ({ glob, reason: "published_page" });
const OG = "public/spring/social/og.png";
const spring = { "public/spring/index.html": "<!doctype html>\n", [OG]: null };
/** An app with one declared picture and one published page; `change` runs before the check, which has the commit as its base. */
const withPage = ({ files = spring, over = {}, change = () => {}, root }) =>
  withApp({ root, files: { [A]: null, ...files }, assets: manifest({ files: [entry(A, "images")], excluded: [page()], ...over }) }, async (app) => {
    await change(app);
    app.add();
    return app.run("assets", "check", "--base", "HEAD");
  });

test("a page that another tool publishes needs no entries, and the note names its folder", async () => {
  const r = await withPage({
    files: { ...spring, "public/spring/video/film.mp4": null, "public/spring/how/index.html": "x", "public/spring/how/a.png": null, "test/fixtures/a.png": null },
    over: { excluded: [page(), { glob: "test/**", reason: "test_fixture" }] },
    change: (app) => (app.write("public/summer/index.html", "x"), app.write("public/summer/og.png")),
  });
  assert.equal(r.code, 0, r.text);
  assert.ok(r.lines.includes("note: 4 media files are left out as part of 2 pages that another tool publishes here: public/spring/ (3), public/summer/ (1). Nothing is checked about them."), r.text);
  assert.ok((await withPage({})).lines.includes("note: 1 media file is left out as part of 1 page that another tool publishes here: public/spring/ (1). Nothing is checked about it."));
  assert.doesNotMatch((await withPage({ files: {} })).text, /another tool publishes/);
});

test("published_page hides no picture of the app: not in the media root, and not in a folder that is no page", async () => {
  const b = "public/media/images/b.png";
  const at = { [b]: null, "public/media/index.html": "x", "public/images/hero.png": null, "public/favicon.svg": null };
  const r = await withPage({ files: { ...spring, ...at } });
  assert.deepEqual(rules(r), ["public/favicon.svg undeclared-file", "public/images/hero.png undeclared-file", `${b} undeclared-file`]);
  for (const f of findingsOf(r)) assert.equal(f.message.includes("The exclusion public/*/** does not cover it: a published page is a folder with an index.html that the glob matches too, and it neither holds public/media/ nor is inside it."), f.file !== "public/favicon.svg", f.message);
  // The app's own index.html makes no page of the whole app, whatever the glob.
  const root = await withPage({ files: { "index.html": "x", "public/images/hero.png": null }, over: { excluded: [page("**")] } });
  assert.deepEqual(rules(root), ["public/images/hero.png undeclared-file"]);
  // Nor does the one beside the media root, and a real page next to it is still one.
  const own = await withPage({ files: { ...spring, "public/index.html": "x", "public/images/hero.png": null }, over: { excluded: [page("public/**")] } });
  assert.deepEqual(rules(own), ["public/images/hero.png undeclared-file"]);
  assert.match(own.text, /public\/spring\/ \(1\)/);
  // A glob that reaches the page's pictures and not the page itself names no page.
  assert.deepEqual(rules(await withPage({ over: { excluded: [page("public/*/social/**")] } })), [`${OG} undeclared-file`]);
});

test("an entry wins over a published page: that file is checked like any other", async () => {
  const placed = (over) => ({ over: { framework_placed: [entry(OG, "images", { required_by: "The page reads it here.", ...over })] } });
  assert.equal((await withPage(placed({}))).code, 0);
  assert.deepEqual(rules(await withPage(placed({ sha256: sha("x") }))), [`${OG} hash-differs`]);
});

test("a link in a published page that leads to media is a finding, and no other reason's", async () => {
  const over = (reason) => ({ outside: { "shared/pics/evil.png": null }, root: "web", files: { [A]: null, "public/spring/index.html": "x" }, assets: manifest({ files: [entry(A, "images")], excluded: [{ glob: "public/*/**", reason }] }) });
  for (const [reason, found] of [["published_page", ["public/spring/pics linked-directory"]], ["documentation_screenshot", []]]) {
    await withApp(over(reason), async (app) => {
      link(app, "public/spring/pics", "../../../shared/pics");
      app.add();
      const r = await app.run("assets", "check");
      assert.deepEqual(rules(r).filter((x) => x.endsWith("linked-directory")), found, reason);
      if (found.length > 0) assert.match(r.text, /Put the files themselves there\. A published page excuses no link\./);
    });
  }
});

test("a picture that leaves a published page for the app is new: nobody here vouched for its rights", async () => {
  const b = "public/media/images/b.png";
  const fixture = { glob: "test/**", reason: "test_fixture" };
  /** The picture was at `from`, left out by `before`; now it is `b`, and the manifest excludes `after`. */
  const moved = (from, { root = ".", facts = UNKNOWN_FACTS, before = [page(), fixture], after = before, files = {}, over = {} } = {}) =>
    withPage({
      root,
      files: { ...spring, ...files, [from]: bytesFor(b) },
      over: { excluded: before, ...over },
      change: (app) => {
        fs.rmSync(path.join(app.dir, from));
        app.write(b);
        app.write("design/assets.json", manifest({ files: [entry(A, "images"), entry(b, "images", facts)], excluded: after }));
      },
    });
  const from = "public/spring/b.png";
  const isNew = [`${b} new-file-not-known`];
  for (const root of [".", "web"]) {
    assert.deepEqual(rules(await moved(from, { root })), isNew, root);
    assert.equal((await moved(from, { root, facts: {} })).code, 0, root);
    for (const old of ["public/images/b.png", "test/b.png"]) assert.equal((await moved(old, { root })).code, 0, `${root}: ${old} is in no page, as before`);
  }
  // The base's own manifest says what was a page there, also when this change drops it.
  const gone = (await moved(from, { after: [] })).lines.filter((l) => l.includes("new-file-not-known"));
  assert.equal(gone.length, 1);
  // A file the base declared, that another manifest owned there, or that came before the base named a page, is an old one.
  assert.equal((await moved(from, { over: { framework_placed: [entry(from, "images", { required_by: "The page reads it here.", ...UNKNOWN_FACTS, sha256: sha(bytesFor(b)), bytes: bytesFor(b).length })] } })).code, 0);
  assert.equal((await moved(from, { before: [], after: [page()] })).code, 0);
  const gen = "public/spring/gen";
  const owned = { managed_elsewhere: [{ directory: gen, manifest: `${gen}/manifest.json`, format: "qontinui-studio" }] };
  assert.equal((await moved(`${gen}/b.png`, { over: owned })).code, 0, "another manifest owned it");
  assert.deepEqual(rules(await moved(`${gen}/b.png`)), isNew, "no one did");
  // An app inside the app answers for its own files, inside a page too.
  for (const at of ["public/inner", "public/spring/inner"]) {
    assert.equal((await moved(`${at}/b.png`, { files: { [`${at}/index.html`]: "x", [`${at}/design/language.dtcg.json`]: "{}" } })).code, 0, at);
  }
  assert.deepEqual(rules(await moved(from, { before: [page(" public/*/** ")] })), isNew, "the parser trims a glob, so this names a page");
});

test("a base manifest that is not JSON: a note says that its pages are not known", async () => {
  const b = "public/media/images/b.png";
  await withApp({ files: { [A]: null, "public/images/b.png": bytesFor(b) }, assets: "{" }, async (app) => {
    fs.rmSync(path.join(app.dir, "public/images/b.png"));
    app.write(b);
    app.write("design/assets.json", manifest({ files: [entry(A, "images"), entry(b, "images", UNKNOWN_FACTS)] }));
    app.add();
    const r = await app.run("assets", "check", "--base", "HEAD");
    assert.equal(r.code, 0, r.text);
    assert.equal(r.lines.filter((l) => l.startsWith("note: design/assets.json is not JSON in HEAD, so whether a file was part of a published page there is not known.")).length, 1, r.text);
  });
});

test("a clone without file contents reads the base's manifest from its remote, or exits 3", async () => {
  const b = "public/media/images/b.png";
  await withApp({ files: { [A]: null, "public/images/b.png": bytesFor(b) }, assets: manifest({ files: [entry(A, "images")] }) }, async (app) => {
    fs.rmSync(path.join(app.dir, "public/images/b.png"));
    app.write(b);
    app.write("design/assets.json", manifest({ files: [entry(A, "images"), entry(b, "images", UNKNOWN_FACTS)] }));
    app.add();
    git(app.repo, "commit", "-q", "-m", "second");
    git(app.repo, "config", "uploadpack.allowFilter", "true");
    const clone = path.join(app.repo, "..", path.basename(app.repo) + "-clone");
    try {
      git(app.repo, "clone", "-q", "--filter=blob:none", `file://${app.repo}`, clone);
      const { main } = await import("../dist/cli.js");
      const lines = [];
      const check = () => main(["assets", "check", "--base", "HEAD~1", "--root", clone], (l) => lines.push(l));
      git(clone, "remote", "set-url", "origin", "file:///nowhere");
      assert.equal(await check(), 3);
      assert.match(lines.join("\n"), /design\/assets\.json of --base HEAD~1 cannot be read.*`--filter`/s);
      git(clone, "remote", "set-url", "origin", `file://${app.repo}`);
      assert.equal(await check(), 0);
    } finally {
      fs.rmSync(clone, { recursive: true, force: true });
    }
  });
});

test("an entry for a file that was part of a published page needs known rights too", async () => {
  const declared = (facts, before) =>
    withPage({
      over: before,
      change: (app) => app.write("design/assets.json", manifest({ files: [entry(A, "images")], framework_placed: [entry(OG, "images", { required_by: "The page reads it here.", ...facts })], excluded: [page()] })),
    });
  assert.deepEqual(rules(await declared(UNKNOWN_FACTS)), [`${OG} new-file-not-known`]);
  assert.equal((await declared({})).code, 0);
  assert.equal((await declared(UNKNOWN_FACTS, { excluded: [] })).code, 0, "the base named no page, so the file is older than that");
});

// ── links to directories, and submodules

const PICS = "public/media/images";
const noMedia = manifest();

/** [what, the app, its links as [path, target], the finding's path or null, words of the finding or the note]. `OUT` in a target is a directory outside the repo. */
const LINKS = [
  ["in the media root, to media elsewhere in the repo", { outside: { "shared/pics/evil.png": null } }, [[PICS, "../../../shared/pics"]], PICS, "a link to a directory"],
  ["in the media root, to a directory without media", { outside: { "shared/docs/a.txt": "x" } }, [[PICS, "../../../shared/docs"]], PICS, "a link to a directory"],
  ["in the media root, out of the repo", {}, [[PICS, "OUT/pics"]], PICS, "a link to a directory"],
  ["in the media root, to nothing", {}, [[PICS, "../../../gone"]], PICS, "leads to nothing here"],
  ["in a video folder, a .json that leads to nothing", {}, [["public/media/video/a.json", "gone.json"]], "public/media/video/a.json", "leads to nothing here"],
  ["in the media root, with the name of a picture", { outside: { "shared/docs/a.txt": "x" } }, [[`${PICS}/a.png`, "../../../../shared/docs"]], `${PICS}/a.png`, "a link to a directory"],
  ["the media root itself", { outside: { "shared/docs/a.txt": "x" } }, [["public/media", "../../shared/docs"]], "public/media", "a link to a directory"],
  ["a folder above the media root", { outside: { "shared/docs/a.txt": "x" } }, [["public", "../shared/docs"]], "public", "a link to a directory"],
  ["elsewhere, to media in the repo", { outside: { "shared/pics/evil.png": null } }, [["src/pics", "../../shared/pics"]], "src/pics", "holds media"],
  ["elsewhere, to media two links away", { outside: { "shared/pics/evil.png": null } }, [["../hop/pics", "../shared/pics"], ["src/pics", "../../hop"]], "src/pics", "holds media"],
  ["elsewhere, to media out of the repo", {}, [["src/pics", "OUT/pics"]], "src/pics", "holds media"],
  ["elsewhere, to a directory without media", { outside: { "shared/docs/a.txt": "x" } }, [["src/docs", "../../shared/docs"]], null, null],
  ["elsewhere, out of the repo, without media", {}, [["src/docs", "OUT/docs"]], null, null],
  ["elsewhere, in a circle", {}, [["src/loop/self", "."]], null, null],
  ["elsewhere, to build output that holds media", { outside: { ".gitignore": "dist/\n", "shared/docs/a.txt": "x" }, built: "../dist/a.png" }, [["src/dist", "../../dist"]], null, null],
  ["elsewhere, to nothing", {}, [["src/pics", "../../gone"]], null, "src/pics is a link that leads to nothing here"],
  ["elsewhere, to media an exclusion covers", { outside: { "shared/pics/evil.png": null }, assets: manifest({ excluded: [{ glob: "test/**", reason: "test_fixture" }] }) }, [["test/pics", "../../shared/pics"]], null, null],
];

for (const [what, over, links, at, words] of LINKS) {
  test(`a tracked link ${what}: ${at === null ? "passes" : "refused"}`, async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "dk-out-"));
    fs.mkdirSync(path.join(out, "pics/deep"), { recursive: true });
    fs.mkdirSync(path.join(out, "docs"));
    fs.writeFileSync(path.join(out, "pics/deep/evil.png"), bytesFor("evil.png"));
    fs.writeFileSync(path.join(out, "docs/a.txt"), "x");
    try {
      await withApp({ root: "web", assets: noMedia, ...over }, async (app) => {
        for (const [rel, target] of links) link(app, rel, target.replace("OUT", out));
        if (over.built) app.write(over.built);
        app.add();
        const r = await app.run("assets", "check");
        assert.equal(r.code, at === null ? 0 : 1, r.text);
        assert.deepEqual(rules(r), at === null ? [] : [`${at} linked-directory`]);
        if (words) assert.ok(r.text.includes(words), r.text);
      });
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
}

test("a submodule in the media root is refused, one elsewhere is named in a note, and a link into it is read from disk", async () => {
  const at = async (sub, more) =>
    withApp({ files: { "README.md": "x" } }, async (app) => {
      git(app.repo, "update-index", "--add", "--cacheinfo", `160000,${git(app.repo, "rev-parse", "HEAD").trim()},${sub}`);
      app.write(`${sub}/x.png`);
      // A real submodule is a repo of its own; without that, git would list its files as this repo's.
      git(path.join(app.dir, sub), "init", "-q");
      await more?.(app);
      return app.run("assets", "check");
    });
  const inside = await at(`${PICS}/sub`);
  assert.equal(inside.code, 1, inside.text);
  assert.deepEqual(rules(inside), [`${PICS}/sub linked-directory`]);
  assert.match(inside.text, /it is a submodule/);
  const elsewhere = await at("vendor/sub");
  assert.equal(elsewhere.code, 0, elsewhere.text);
  assert.match(elsewhere.text, /note: vendor\/sub is a submodule\. Its files are not checked here\./);
  const linked = await at("vendor/sub", (app) => {
    link(app, "src/pics", "../vendor/sub");
    git(app.repo, "add", "src/pics");
  });
  assert.deepEqual(rules(linked), ["src/pics linked-directory"]);
});

test("a link to a directory that cannot be read in full is named in a note, and never passes in silence", async () => {
  const note = (r, at) => r.lines.filter((l) => l === `note: ${at} is a link to a directory, and a part of it cannot be read. Whether it holds media is not known.`).length;
  // A plain clone leaves a submodule's directory empty.
  await withApp({ files: { "README.md": "x" } }, async (app) => {
    git(app.repo, "update-index", "--add", "--cacheinfo", `160000,${git(app.repo, "rev-parse", "HEAD").trim()},vendor/s`);
    fs.mkdirSync(path.join(app.dir, "vendor/s"), { recursive: true });
    link(app, "src/s", "../vendor/s");
    link(app, "src/vendor", "../vendor");
    git(app.repo, "add", "src");
    const r = await app.run("assets", "check");
    assert.equal(r.code, 0, r.text);
    assert.deepEqual([note(r, "src/s"), note(r, "src/vendor")], [1, 1], r.text);
  });
  // A sparse checkout leaves a file out; a file someone deleted is gone.
  for (const [drop, notes] of [[leaveOut, 1], [(app, f) => fs.rmSync(path.join(app.repo, f)), 0]]) {
    await withApp({ root: "web", outside: { "shared/pics/evil.png": null, "shared/pics/a.txt": "x" } }, async (app) => {
      link(app, "src/pics", "../../shared/pics");
      app.add();
      drop(app, "shared/pics/evil.png");
      const r = await app.run("assets", "check");
      assert.equal(r.code, 0, r.text);
      assert.equal(note(r, "src/pics"), notes, r.text);
    });
  }
});

test("where git writes links as text files, a tracked link in the media root is judged as on any other computer", async () => {
  const links = { [PICS]: "../../../shared/docs", "public/media/fonts/OFL.txt": "../../../licenses/OFL.txt", "public/media/video/gone": "../../../gone", "public/media/video/wave.json": "../../../lottie/wave.json", "src/docs": "../../shared/docs" };
  await withApp({ root: "web", assets: noMedia, files: { "licenses/OFL.txt": "x", "lottie/wave.json": null }, outside: { "shared/docs/a.txt": "x" } }, async (app) => {
    for (const [rel, target] of Object.entries(links)) link(app, rel, target);
    app.add();
    const real = await app.run("assets", "check");
    git(app.repo, "config", "core.symlinks", "false");
    for (const rel of Object.keys(links)) fs.rmSync(path.join(app.dir, rel));
    git(app.repo, "checkout", "--", ".");
    assert.ok(fs.lstatSync(path.join(app.dir, PICS)).isFile());
    const r = await app.run("assets", "check");
    assert.equal(r.code, 1, r.text);
    assert.deepEqual(rules(r), [`${PICS} linked-directory`, "public/media/video/gone linked-directory", "public/media/video/wave.json undeclared-file"]);
    assert.deepEqual(findingsOf(r), findingsOf(real), "the same findings, word for word");
    assert.match(r.text, /note: src\/docs is a link to a directory, and a part of it cannot be read/);
  });
});

test("a tracked link that a real animation replaced, before git add, is media like the animation itself", async () => {
  const anim = "public/media/video/wave.json";
  await withApp({ assets: noMedia, files: { "lottie/wave.json": null } }, async (app) => {
    link(app, anim, "../../../lottie/wave.json");
    app.add();
    fs.rmSync(path.join(app.dir, anim));
    app.write(anim);
    for (const staged of [false, true]) {
      if (staged) app.add();
      const r = await app.run("assets", "check");
      assert.equal(r.code, 1, r.text);
      assert.deepEqual(rules(r), [`${anim} undeclared-file`], `staged: ${staged}`);
    }
  });
});

test("a declared file behind a link is told what is in its way, not to run git add", async () => {
  await withApp({ root: "web", outside: { "shared/pics/a.png": bytesFor(A) }, assets: good().assets }, async (app) => {
    link(app, PICS, "../../../shared/pics");
    app.add();
    const r = await app.run("assets", "check", "--base", "HEAD");
    assert.equal(r.code, 1, r.text);
    assert.deepEqual(rules(r), [`${PICS} linked-directory`, `${A} symlink`]);
    assert.ok(r.text.includes(`it lies behind ${PICS}, which is a link`), r.text);
  });
});

// ── a nested app root

test("an app root in the media root, or around it, hides nothing and is a finding", async () => {
  const evil = `${PICS}/evil.png`;
  for (const root of ["public/media", PICS, "public"]) {
    await withApp({ files: { [`${root}/design/compiled.json`]: "{}", [evil]: null } }, async (app) => {
      const r = await app.run("assets", "check");
      assert.equal(r.code, 1, r.text);
      assert.deepEqual(rules(r).sort(), [`${root}/design app-in-media-root`, `${evil} undeclared-file`].sort(), root);
    });
  }
});

test("the app's own design folder makes no nested app, wherever --source says it is", async () => {
  const at = (design, files, assets, ...more) =>
    withApp({ source: null, assets: null, files: { [`${design}/language.dtcg.json`]: "{}", [`${design}/assets.json`]: assets, ...files } }, (app) =>
      app.run("assets", "check", "--source", `${design}/language.dtcg.json`, ...more));
  const deeper = await at("app/design", { "app/y.png": null }, manifest());
  assert.deepEqual(rules(deeper), ["app/y.png undeclared-file"], deeper.text);
  assert.doesNotMatch(deeper.text, /an app of its own/);
  const extension = await at("src/design", { "src/media/images/a.png": null }, manifest({ framework: "browser-extension", files: [entry("src/media/images/a.png", "images", { sha256: sha(bytesFor("src/media/images/a.png")) })] }));
  assert.equal(extension.code, 0, extension.text);
  // A design folder inside the app's own hides none of the app's originals.
  const inside = await at("design", { "design/design/compiled.json": "{}", "design/sources/images/b.png": null }, manifest());
  assert.deepEqual(rules(inside), ["design/sources/images/b.png undeclared-file"], inside.text);
});

test("every other nested app that is skipped is named in a note", async () => {
  const files = { "packages/a/design/assets.json": "{}", "packages/b/design/language.dtcg.json": "{}" };
  const note = (n) => `note: ${n}/ is an app of its own, because it has its own design/ folder. Its files are not checked here.`;
  for (const assets of [manifest(), null]) {
    await withApp({ files, assets }, async (app) => {
      const r = await app.run("assets", "check");
      assert.deepEqual(r.lines.filter((l) => l.startsWith("note: packages/")), [note("packages/a"), note("packages/b")]);
    });
  }
});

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

test("check counts the font files whose family is not written", async () => {
  const font = "public/media/fonts/Inter.woff2";
  const note = /note: 1 font file has no family written yet, so no typeface finds it\./;
  await withApp({ files: { [font]: null }, assets: null }, async (app) => {
    for (const [family, said] of [["unknown", true], ["Inter", false]]) {
      app.write("design/assets.json", manifest({ files: [entry(font, "fonts", { family })] }));
      app.add();
      const r = await app.run("assets", "check");
      assert.equal(r.code, 0, r.text);
      assert.equal(note.test(r.text), said, r.text);
    }
  });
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

test("a new picture of another manifest is asked for what its format records, and never for what it cannot", async () => {
  const hero = "public/image-slots/hero.webp";
  const terms = { commercial_use: "yes", tos_reviewed: "2026-10-01", source: "https://example.com/terms" };
  const check = async (over) =>
    withApp({ files: { "public/image-slots/old.webp": null, [STUDIO]: studio({ old: slot("old.webp") }) }, assets: managedApp().assets }, async (app) => {
      app.write(hero);
      app.write(STUDIO, studio({ old: slot("old.webp"), "home.hero": { ...slot("hero.webp"), ...over } }));
      app.add();
      return { plain: await app.run("assets", "check"), based: await app.run("assets", "check", "--base", "HEAD") };
    });

  // What studio writes for every picture it publishes: accepted, though it has no alt text and says nothing of an origin.
  const full = await check({ licence: terms, binding: {} });
  assert.equal(full.based.code, 0, full.based.text);
  // `old` has no licence on record: older than the base, so it is counted and not refused.
  assert.match(full.based.text, /note: 1 file has an origin, a licence or an AI mark that is not known\./);
  assert.match(full.based.text, /note: 1 file has no used_for or alt written yet\./);

  // Terms that forbid commercial use are known. A site that sells nothing may publish such a picture.
  const no = await check({ licence: { ...terms, commercial_use: "no" } });
  assert.equal(no.based.code, 0, no.based.text);
  assert.match(no.based.text, /note: 2 files have an origin, a licence/, "the closed list has no word for it, so it counts as not known");

  for (const [what, over, open] of [
    ["no licence", {}, "licence"],
    ["a licence nobody reviewed", { licence: { ...terms, tos_reviewed: null } }, "licence"],
    ["unknown terms", { licence: { ...terms, commercial_use: "unknown" } }, "licence"],
    ["no AI mark", { licence: terms, ai_generated: undefined }, "ai_generated"],
    ["neither", { ai_generated: undefined }, "licence or its ai_generated"],
  ]) {
    const r = await check(over);
    assert.equal(r.plain.code, 0, `${what}: without a base nothing is new`);
    assert.deepEqual(rules(r.based), [`${hero} new-file-not-known`], what);
    assert.ok(r.based.text.includes(`does not record its ${open}. Publish it again from qontinui-studio`), r.based.text);
  }
});

test("a declared link that leads nowhere is the finding, with a base too", async () => {
  await withApp(good(), async (app) => {
    link(app, A, "gone.png");
    app.add();
    const r = await app.run("assets", "check", "--base", "HEAD");
    assert.equal(r.code, 1, r.text);
    assert.deepEqual(rules(r), [`${A} symlink`]);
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
  for (const root of [".", "apps/web"]) {
    await withApp({ root, files: { [A]: null }, assets: manifest({ files: [entry(A, "images", UNKNOWN_FACTS)] }) }, async (app) => {
      app.write(A, bytesFor(A, "retouched"));
      await app.run("assets", "sync");
      const r = await app.run("assets", "check", "--base", "HEAD");
      assert.equal(r.code, 0, `${root}: ${r.text}`);
    });
  }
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
    assert.match(r.text, /to write: each font file: family/);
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
      [["assets", "check", "--out", "src/design"], "do not apply to assets"],
      [["assets", "sync", "--file", "x"], "do not apply to assets"],
      [["assets", "init", "--kit-dir", "x"], "do not apply to assets"],
      [["assets", "init", "--framework", "react"], "--framework react is not known"],
      [["assets", "check", "--base", "--output=x"], "--base needs a value"],
      [["assets", "check", "--base", "-x"], "--base -x is not a git ref"],
      [["assets", "check", "--base", ""], "--base needs a value"],
    ]) {
      const r = await app.run(...argv);
      assert.equal(r.code, 2, argv.join(" "));
      assert.ok(r.text.includes(words), `${argv.join(" ")}: ${r.text}`);
    }
    assert.ok(!fs.existsSync(path.join(app.dir, "design/assets.json")));
  });
});

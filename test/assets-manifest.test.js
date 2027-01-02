// design/assets.json as text: one refusal per rule, the published JSON files, and the media table.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Ajv from "ajv";
import { MEDIA_TYPE_TABLE, ManifestError, bytesMatch, parseAssets } from "../dist/index.js";
import { schemaFiles } from "../dist/assets/schema.js";
import { sameText } from "../dist/text.js";
import { bytesFor, entry, manifest } from "./app.js";
import { ROOT } from "./helpers.js";

const schemaOf = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, "schema", name), "utf8"));
const schema = schemaOf("assets.schema.json");
const validate = new Ajv({ schemaId: "auto", allErrors: true }).compile(schema);

const PNG = "public/media/images/a.png";
const FONT = "public/media/fonts/Inter.woff2";
const one = (over, p = PNG, category = "images") => manifest({ files: [entry(p, category, over)] });
const LIB = { kind: "icons", name: "lucide", used_for: "The icons of the console.", origin: "vendored", licence: "ISC", ai_generated: false };
const MANAGED = { directory: "public/image-slots", manifest: "public/image-slots/studio-manifest.json", format: "qontinui-studio" };

/** A manifest that must be read. */
const ACCEPTED = {
  "an app with nothing in it": manifest(),
  "the lists left out": { schema_version: 1, title: "unknown", framework: "next", identity: { logo: "none", reason: "A tool for developers; it has no brand." } },
  "a picture with alt": one(),
  "a decorative picture": one({ alt: undefined, decorative: true }),
  "facts that are not known": one({ title: "unknown", used_for: "unknown", alt: "unknown", origin: "unknown", licence: "unknown", ai_generated: null }),
  "a commercial licence with its note": one({ licence: "commercial", licence_note: "Bought from a picture library." }),
  "a font with its family and licence text": one({ licence: "OFL-1.1", licence_file: "public/media/fonts/OFL.txt", source: "https://rsms.me/inter/" }, FONT, "fonts"),
  "a logo in use that nobody decided": manifest({ identity: { logo: "public/media/brand/l.svg", state: "in_use" }, files: [entry("public/media/brand/l.svg", "brand", { role: "logo" })] }),
  "a declared logo": manifest({ identity: { logo: "public/media/brand/l.svg" }, files: [entry("public/media/brand/l.svg", "brand", { role: "logo" })] }),
  "a file a framework places": manifest({ framework_placed: [entry("src/app/icon1.png", "icons", { required_by: "Next.js serves the icon from here." })] }),
  "another manifest's directory": manifest({ managed_elsewhere: [MANAGED] }),
  "libraries": manifest({ libraries: [LIB, { ...LIB, kind: "font", name: "Geist", family: "Geist", licence: "OFL-1.1" }] }),
  "a hosted font with its provider": manifest({ libraries: [{ ...LIB, kind: "font", name: "Geist", family: "Geist", provider: "google-fonts" }] }),
  "an exclusion": manifest({ excluded: [{ glob: "test/**", reason: "test_fixture" }] }),
  "a declared file where another tool publishes pages": manifest({ files: [entry(PNG, "images")], excluded: [{ glob: "public/*/**", reason: "published_page" }] }),
  "comments and $schema": { $schema: "x", ...manifest({ files: [entry(PNG, "images", { $comment: "x" })] }) },
  "a repo without an app": { schema_version: 1, apps: "none", reason: "A library." },
};

test("what the standard allows is read, by the parser and by the published schema", () => {
  for (const [name, doc] of Object.entries(ACCEPTED)) {
    assert.doesNotThrow(() => parseAssets(doc), name);
    assert.ok(validate(doc), `${name}: ${JSON.stringify(validate.errors)}`);
  }
});

/** One broken manifest per rule: [what, document, rule, words of the message, does the published schema refuse it too]. */
const REFUSED = [
  ["not an object", [], "bad-manifest", "is not a JSON object", true],
  ["another version", manifest({ schema_version: 2 }), "bad-manifest", "reads version 1", true],
  ["a path above the app root", one({ path: "../.env.png" }), "outside-app", "leaves the app root", true],
  ["a path that climbs out midway", one({ path: "public/../../x.png" }), "outside-app", "leaves the app root", true],
  ["an absolute path", one({ path: "/etc/a.png" }), "outside-app", "is an absolute path", true],
  ["a Windows path", one({ path: "C:/a.png" }), "outside-app", "is an absolute path", true],
  ["a backslash", one({ path: "public\\a.png" }), "outside-app", "backslash", true],
  ["a control character in a path", one({ path: "public/a\u0007.png" }), "outside-app", "holds a control character", false],
  ["a line break in a path", one({ path: "public/a\nb: fake-rule: x.png" }), "outside-app", "holds a control character", false],
  ["a path with an empty part", one({ path: "public//a.png" }), "outside-app", "plain path", true],
  ["a licence text outside the app", one({ licence_file: "../LICENSE" }), "outside-app", "leaves the app root", true],
  ["an exclusion outside the app", manifest({ excluded: [{ glob: "../**", reason: "test_fixture" }] }), "outside-app", "leaves the app root", true],
  ["a source file as media", one({ path: "src/secret.ts" }), "not-media", "is not a media file", false],
  ["an unknown category", one({ category: "pictures" }), "unknown-category", "brand, icons, images, video, fonts", true],
  ["a category its type cannot have", one({ category: "fonts" }), "wrong-category", "is a picture, and its category is fonts", false],
  ["no title", one({ title: undefined }), "missing-field", "has no title", true],
  ["no used_for", one({ used_for: " " }), "missing-field", "has no used_for", true],
  ["no origin", one({ origin: undefined }), "missing-field", "has no origin", true],
  ["an unknown origin word", one({ origin: "found" }), "bad-value", 'the origin "found"', true],
  ["no ai_generated", one({ ai_generated: undefined }), "missing-field", "null when it is not known", true],
  ["an ai_generated in words", one({ ai_generated: "no" }), "bad-value", "Write true, false, or null", true],
  ["neither alt nor decorative", one({ alt: undefined }), "missing-alt", "neither alt nor decorative", true],
  ["both alt and decorative", one({ decorative: true }), "bad-value", "Keep one", true],
  ["decorative: false", one({ alt: undefined, decorative: false }), "bad-value", "Write true", true],
  ["a font with alt", one({ alt: "x" }, FONT, "fonts"), "bad-value", "has no text alternative", true],
  ["a font without a family", one({ family: undefined }, FONT, "fonts"), "missing-field", "has no family", true],
  ["a picture with a family", one({ family: "Inter" }), "bad-value", "only a font has one", true],
  ["a licence that is no SPDX id", one({ licence: "MIT License" }), "bad-licence", "is not an SPDX id", false],
  ["a commercial licence without a note", one({ licence: "commercial" }), "missing-licence-note", "has a commercial licence and no licence_note", true],
  ["a commercial licence whose note says nothing", one({ licence: "commercial", licence_note: "unknown" }), "missing-licence-note", "has a commercial licence and no licence_note", false],
  ["no hash", one({ sha256: undefined }), "missing-hash", "Run `design-kit assets sync`", true],
  ["a hash that is none", one({ sha256: "ABC" }), "bad-value", "64 lowercase hex digits", true],
  ["a size that is none", one({ bytes: -1 }), "bad-value", "not a whole number", true],
  ["an unknown key", one({ licens: "own" }), "unknown-key", '"licens"', true],
  ["the same path twice", manifest({ files: [entry(PNG, "images"), entry(PNG, "images")] }), "duplicate-path", "is declared twice", false],
  ["the same path in both lists", manifest({ files: [entry(PNG, "images")], framework_placed: [entry(PNG, "images", { required_by: "x" })] }), "duplicate-path", "is declared twice", false],
  ["a placed file without its reason", manifest({ framework_placed: [entry(PNG, "images")] }), "missing-reason", "without required_by", true],
  ["required_by on a file of the media root", one({ required_by: "x" }), "unknown-key", "required_by", true],
  ["an exclusion without its reason", manifest({ excluded: [{ glob: "test/**" }] }), "missing-reason", "the exclusion test/** has no reason", true],
  ["an exclusion with a reason of its own", manifest({ excluded: [{ glob: "test/**", reason: "old" }] }), "missing-reason", "test_fixture, golden_frame, research_output, documentation_screenshot, published_page", true],
  ["a declared file that is excluded", manifest({ files: [entry(PNG, "images")], excluded: [{ glob: "public/**", reason: "test_fixture" }] }), "declared-and-excluded", "Keep one of the two", false],
  ["a declared file another manifest owns", manifest({ files: [entry("public/image-slots/a.webp", "images")], managed_elsewhere: [MANAGED] }), "two-owners", "studio-manifest.json owns public/image-slots/", false],
  ["another manifest's directory listed twice", manifest({ managed_elsewhere: [MANAGED, { ...MANAGED, manifest: "public/other.json" }] }), "duplicate-path", "managed_elsewhere names public/image-slots twice", false],
  ["another manifest listed twice", manifest({ managed_elsewhere: [MANAGED, { ...MANAGED, directory: "public/other" }] }), "duplicate-path", "studio-manifest.json twice", false],
  ["a manifest format nobody reads", manifest({ managed_elsewhere: [{ ...MANAGED, format: "other" }] }), "bad-value", "qontinui-studio", true],
  ["a font library without a family", manifest({ libraries: [{ ...LIB, kind: "font" }] }), "missing-field", "the library lucide is a font and has no family", true],
  ["an icon library with a family", manifest({ libraries: [{ ...LIB, family: "Lucide" }] }), "bad-value", "the library lucide has a family, and only a font has one", true],
  ["an icon library with a provider", manifest({ libraries: [{ ...LIB, provider: "google-fonts" }] }), "bad-value", "the library lucide has a provider, and only a font has one", true],
  ["a provider the kit does not know", manifest({ libraries: [{ ...LIB, kind: "font", family: "Geist", provider: "Google" }] }), "bad-value", "google-fonts", true],
  ["no identity", manifest({ identity: undefined }), "missing-logo", "identity.logo is missing", true],
  ["an undecided logo with nothing that stands in", manifest({ identity: { logo: "undecided" } }), "missing-reason", "without stands_in", true],
  ["an undecided logo with a reason", manifest({ identity: { logo: "undecided", stands_in: "The name as text", reason: "x" } }), "bad-value", 'identity.reason belongs to "none"', true],
  ["no logo, and something that stands in", manifest({ identity: { logo: "none", reason: "x", stands_in: "The name as text" } }), "bad-value", 'identity.stands_in belongs to "undecided"', true],
  ["a logo with a state the kit does not know", manifest({ identity: { logo: "public/media/brand/l.svg", state: "decided" }, files: [entry("public/media/brand/l.svg", "brand", { role: "logo" })] }), "bad-value", 'The one value is "in_use"', true],
  ["a logo with a padded state", manifest({ identity: { logo: "public/media/brand/l.svg", state: " in_use " }, files: [entry("public/media/brand/l.svg", "brand", { role: "logo" })] }), "bad-value", 'identity.state is " in_use "', true],
  ["a logo with an empty state", manifest({ identity: { logo: "public/media/brand/l.svg", state: null }, files: [entry("public/media/brand/l.svg", "brand", { role: "logo" })] }), "bad-value", "identity.state is null", true],
  ["a logo in use that never ships", manifest({ identity: { logo: "design/sources/brand/l.svg", state: "in_use" }, files: [entry("design/sources/brand/l.svg", "brand", { role: "logo" })] }), "bad-value", "nothing in design/sources/ ships", true],
  ["an undecided logo with a state", manifest({ identity: { logo: "undecided", stands_in: "The name as text", state: "in_use" } }), "bad-value", "identity.state belongs to a logo that is named", true],
  ["no logo, and a state", manifest({ identity: { logo: "none", reason: "x", state: "in_use" } }), "bad-value", "identity.state belongs to a logo that is named", true],
  ["no logo and no reason", manifest({ identity: { logo: "none" } }), "missing-reason", "without a reason", true],
  ["a logo that is not declared", manifest({ identity: { logo: "public/media/brand/l.svg" } }), "logo-not-declared", "has no entry", false],
  ["no framework", manifest({ framework: undefined }), "missing-field", "has no framework", true],
  ["a list that is none", manifest({ files: {} }), "bad-value", "files is not a list", true],
  ["apps with another word", { schema_version: 1, apps: "some", reason: "x" }, "bad-value", 'The one value is "none"', true],
  ["no apps and no reason", { schema_version: 1, apps: "none" }, "missing-reason", "without a reason", true],
  ["no apps, and files", { schema_version: 1, apps: "none", reason: "x", files: [] }, "unknown-key", '"files"', true],
];

for (const [what, doc, rule, words, bySchema] of REFUSED) {
  test(`refused: ${what} (${rule})`, () => {
    const json = JSON.parse(JSON.stringify(doc));
    assert.throws(
      () => parseAssets(json),
      (e) => e instanceof ManifestError && e.findings.length === 1 && e.findings[0].rule === rule && e.findings[0].message.includes(words) && !e.findings[0].message.includes("\n"),
      `${what}: one finding, ${rule}, "${words}"`,
    );
    assert.equal(validate(json), !bySchema, "the published schema and the parser agree on this one as the table says");
  });
}

test("every problem is reported at once", () => {
  assert.throws(
    () => parseAssets(manifest({ title: undefined, identity: undefined, files: [entry("../a.png", "pictures")] })),
    (e) => {
      assert.deepEqual(e.findings.map((f) => f.rule), ["missing-field", "missing-logo", "outside-app", "unknown-category"]);
      return true;
    },
  );
});

test("sync may read an entry without a hash, and nothing else is waived", () => {
  assert.doesNotThrow(() => parseAssets(JSON.parse(JSON.stringify(one({ sha256: undefined, bytes: undefined }))), { needHashes: false }));
  assert.throws(() => parseAssets(one({ sha256: "x" }), { needHashes: false }), ManifestError);
});

test("the committed schema and media table are what the code says", () => {
  for (const [name, text] of Object.entries(schemaFiles())) {
    assert.ok(sameText(fs.readFileSync(path.join(ROOT, "schema", name), "utf8"), text), `schema/${name} is stale: run npm run schemas`);
  }
  const table = schemaOf("media-types.json");
  assert.deepEqual(table.categories, ["brand", "icons", "images", "video", "fonts"]);
  assert.deepEqual(table.types, MEDIA_TYPE_TABLE);
  // The package must carry them: a reader outside TypeScript has nothing else.
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(pkg.files.includes("schema"));
  for (const name of Object.keys(schemaFiles())) assert.equal(pkg.exports[`./schema/${name}`], `./schema/${name}`);
});

test("the media list is closed, and each type is recognised from its bytes", () => {
  const all = MEDIA_TYPE_TABLE.flatMap((r) => Object.keys(r.extensions));
  assert.deepEqual(all, ["png", "jpg", "jpeg", "webp", "avif", "gif", "svg", "ico", "icns", "mp4", "webm", "json", "woff2", "woff", "ttf", "otf"]);
  for (const ext of all) {
    assert.equal(bytesMatch(`x.${ext}`, bytesFor(`x.${ext}`)), true, ext);
    assert.equal(bytesMatch(`x.${ext}`, Buffer.from("DATABASE_URL=postgres://")), false, `text named .${ext}`);
  }
  for (const other of ["a.env", "a.ts", "a.html", "a.pdf", "a.txt", "png"]) assert.equal(bytesMatch(other, bytesFor("x.png")), false, other);
});

test("bytes of a neighbouring format do not pass", () => {
  const as = (name, buf) => bytesMatch(name, buf);
  assert.equal(as("a.webp", Buffer.from("RIFF\0\0\0\0WAVE", "latin1")), false);
  assert.equal(as("a.mp4", bytesFor("a.avif")), false, "an AVIF picture is an ISO file too");
  assert.equal(as("a.avif", bytesFor("a.mp4")), false);
  assert.equal(as("a.avif", Buffer.from("\0\0\0\x18ftypmif1\0\0\0\0mif1avif", "latin1")), true, "avif among the compatible brands");
  assert.equal(as("a.webm", Buffer.from("\x1a\x45\xdf\xa3\x42\x82\x88matroska", "latin1")), false);
  assert.equal(as("a.svg", Buffer.from("<html><svg/></html>")), false);
  assert.equal(as("a.svg", Buffer.from('\uFEFF<?xml version="1.0"?><!DOCTYPE svg PUBLIC "x" "y"><!-- c --><svg>')), true);
  assert.equal(as("a.json", Buffer.from('{"v":"5","layers":{}}')), false);
});

// Fixtures: a temp app in its own git repo, with real file signatures and a media manifest.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { main } from "../dist/cli.js";
import { leaf } from "./project.js";

// A test run started by a git hook inherits that repo's GIT_DIR and index: never let a fixture write there.
for (const k of ["GIT_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE", "GIT_PREFIX", "GIT_OBJECT_DIRECTORY", "GIT_COMMON_DIR"]) delete process.env[k];

export const git = (dir, ...args) =>
  execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

/** Bytes a reader recognises as the file's type. `salt` makes two files of one type differ. */
export function bytesFor(name, salt = name) {
  const b = (...parts) => Buffer.concat([...parts, salt].map((p) => (typeof p === "string" ? Buffer.from(p, "latin1") : p)));
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  switch (ext) {
    case "png": return b("\x89PNG\r\n\x1a\n");
    case "jpg":
    case "jpeg": return b("\xff\xd8\xff\xe0");
    case "gif": return b("GIF89a");
    case "webp": return b("RIFF\x00\x00\x00\x00WEBP");
    case "avif": return b("\x00\x00\x00\x14ftypmif1\x00\x00\x00\x00avif");
    case "svg": return Buffer.from(`<?xml version="1.0"?>\n<!-- ${salt} -->\n<svg xmlns="http://www.w3.org/2000/svg"/>\n`);
    case "ico": return b("\x00\x00\x01\x00");
    case "icns": return b("icns");
    case "mp4": return b("\x00\x00\x00\x18ftypisom\x00\x00\x00\x00");
    case "webm": return b("\x1a\x45\xdf\xa3\x9fB\x82\x84webm");
    case "json": return Buffer.from(JSON.stringify({ v: "5.7.4", layers: [], nm: salt }));
    case "woff2": return b("wOF2");
    case "woff": return b("wOFF");
    case "ttf": return b("\x00\x01\x00\x00");
    case "otf": return b("OTTO");
    default: return Buffer.from(salt);
  }
}

export const sha = (buf) => createHash("sha256").update(buf).digest("hex");

/** A complete, known entry for a file; `over` replaces or (with undefined) removes keys. */
export function entry(p, category, over = {}) {
  const buf = bytesFor(p);
  const font = category === "fonts";
  const e = {
    path: p,
    category,
    title: "A title",
    used_for: "Shown on the first page.",
    ...(font ? { family: "Inter" } : { alt: "What it shows" }),
    sha256: sha(buf),
    bytes: buf.length,
    origin: "created",
    licence: "own",
    ai_generated: false,
    ...over,
  };
  for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  return e;
}

export const manifest = (over = {}) => ({
  schema_version: 1,
  title: "Shop",
  framework: "vite",
  identity: { logo: "undecided", stands_in: "The name as text" },
  files: [],
  framework_placed: [],
  managed_elsewhere: [],
  libraries: [],
  excluded: [],
  ...over,
});

const SOURCE = { $extensions: { qontinui: { name: "shop" } }, color: { brand: { primary: leaf("color", "#336699", "declared") } } };

/**
 * A temp git repo with an app in `root` (default: the repo itself). `files` maps
 * a path to its content, or to null for bytes that fit its name.
 */
export function mkApp({ files = {}, assets = manifest(), source = SOURCE, root = ".", outside = {}, commit = true } = {}) {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dk-app-")));
  const dir = path.join(repo, root);
  const write = (rel, content = null, base = dir) => {
    const abs = path.join(base, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const isText = typeof content === "string" || Buffer.isBuffer(content);
    fs.writeFileSync(abs, content === null ? bytesFor(rel) : isText ? content : JSON.stringify(content, null, 2) + "\n");
  };
  if (source) write("design/language.dtcg.json", source);
  if (assets) write("design/assets.json", assets);
  for (const [rel, content] of Object.entries(files)) write(rel, content);
  for (const [rel, content] of Object.entries(outside)) write(rel, content, repo);
  git(repo, "init", "-q", "-b", "main");
  git(repo, "add", "-A");
  if (commit) git(repo, "commit", "-q", "-m", "base");
  const run = async (...argv) => {
    const lines = [];
    const code = await main([...argv, "--root", dir], (s) => lines.push(...s.split("\n")));
    return { code, lines, text: lines.join("\n") };
  };
  return {
    repo,
    dir,
    write,
    run,
    add: () => git(repo, "add", "-A"),
    read: (rel) => fs.readFileSync(path.join(dir, rel), "utf8"),
    readJson: (rel) => JSON.parse(fs.readFileSync(path.join(dir, rel), "utf8")),
    cleanup: () => fs.rmSync(repo, { recursive: true, force: true }),
  };
}

/** Run `fn` with a fresh app and remove it afterwards. */
export async function withApp(opts, fn) {
  const app = mkApp(opts);
  try {
    return await fn(app);
  } finally {
    app.cleanup();
  }
}

/** The findings of a check as `{ file, rule }`, read back from the printed lines. */
export const findingsOf = (r) =>
  r.lines
    .map((l) => /^(\S+): ([a-z-]+): (.+)$/.exec(l))
    .filter((m) => m !== null && m[1] !== "note")
    .map((m) => ({ file: m[1], rule: m[2], message: m[3] }));

/**
 * `design-kit assets init`: write the first `design/assets.json` from the files
 * git tracks. It states what a file tree can show (path, type, size, hash, the
 * paths a framework fixes) and writes `unknown` for everything else, so a
 * person or an agent fills in facts and never has to correct a guess.
 */
import fs from "node:fs";
import path from "node:path";
import { ManifestError } from "./findings.js";
import type { TrackedFile } from "./git.js";
import { mediaRootOf, sourcesRoot, tauriFrontend } from "./layout.js";
import { CATEGORIES, type Category } from "./media-types.js";
import { manifestPath, type ManifestLocation } from "./manifest.js";
import { rowOf } from "./recognise.js";
import { scanApp } from "./scan.js";
import { hashOf, manifestText, orderedEntry } from "./sync.js";
import { ASSETS_SCHEMA_VERSION, UNKNOWN, type Exclusion, type Framework, type ManagedDirectory } from "./types.js";
import { globToRegExp } from "./glob.js";

export interface InitOptions extends ManifestLocation {
  /** Default: read from the app's own config files. */
  framework?: Framework | null;
  title?: string | null;
}

export interface InitResult {
  file: string;
  framework: Framework;
  files: number;
  placed: number;
  /** What a person still has to write, one line each. */
  next: string[];
}

function readJson(rootDir: string, rel: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(fs.readFileSync(path.join(rootDir, rel), "utf8"));
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** A browser extension's own manifest, at the app root or in `src/`. */
const extensionManifest = (rootDir: string, paths: ReadonlySet<string>): string | null =>
  ["manifest.json", "src/manifest.json"].find((p) => paths.has(p) && readJson(rootDir, p)?.["manifest_version"] !== undefined) ?? null;

/** The kind of app, from the config file each framework requires; null when none is there. */
export function detectFramework(rootDir: string, files: readonly TrackedFile[]): Framework | null {
  const paths = new Set(files.map((f) => f.path));
  const config = (name: string): boolean => [...paths].some((p) => !p.includes("/") && p.startsWith(`${name}.`));
  if (config("next.config")) return "next";
  if (config("docusaurus.config")) return "docusaurus";
  if (config("app.config") || (paths.has("app.json") && readJson(rootDir, "app.json")?.["expo"] !== undefined)) return "expo";
  if (extensionManifest(rootDir, paths) !== null) return "browser-extension";
  if (config("vite.config")) return "vite";
  const tauri = tauriFrontend(rootDir);
  if (tauri?.dir && paths.has(tauri.dir === "." ? "index.html" : `${tauri.dir}/index.html`)) return "tauri-html";
  if (paths.has("index.html")) return "static";
  return null;
}

/** Every string anywhere in a JSON value. */
const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : typeof v === "object" && v !== null ? Object.values(v).flatMap(strings) : []);

/** The files whose path something other than the app's own code fixes, each with what fixes it. */
function frameworkPlaced(rootDir: string, framework: Framework, media: readonly TrackedFile[], all: readonly TrackedFile[]): Map<string, string> {
  const out = new Map<string, string>();
  const paths = new Set(all.map((f) => f.path));
  const named = (config: string, bases: readonly string[]): void => {
    const values = strings(readJson(rootDir, config));
    for (const f of media) {
      if (values.some((v) => bases.some((b) => path.posix.join(b, v) === f.path))) out.set(f.path, `${config} names this path.`);
    }
  };
  for (const { path: p } of media) {
    if (framework === "next" && /^(?:src\/)?app\/(?:.+\/)?(?:favicon\.ico|(?:icon|apple-icon)\d*\.[a-z]+)$/.test(p)) out.set(p, "Next.js serves the app's icon from this path.");
    if (framework === "next" && /^(?:src\/)?app\/(?:.+\/)?(?:opengraph-image|twitter-image)\d*\.[a-z]+$/.test(p)) out.set(p, "Next.js serves the picture of a shared link from this path.");
    if (p.startsWith("src-tauri/icons/")) out.set(p, "Tauri builds the application's icon from src-tauri/icons/.");
    if (p === "public/favicon.ico") out.set(p, "Browsers ask for /favicon.ico.");
  }
  if (framework === "expo") named("app.json", ["."]);
  const tauri = tauriFrontend(rootDir);
  if (tauri) named(tauri.config, [path.posix.dirname(tauri.config)]);
  const extension = extensionManifest(rootDir, paths);
  // The build copies `src/icons/` to `icons/`, which is the path the extension's manifest names.
  if (framework === "browser-extension" && extension) named(extension, [".", "src", path.posix.dirname(extension)]);
  return out;
}

/** Directories whose pictures are evidence of a test, by their conventional names. */
const TEST_DIRS: readonly { dir: RegExp; reason: Exclusion["reason"] }[] = [
  { dir: /^(?:__)?goldens?(?:__)?$/, reason: "golden_frame" },
  { dir: /^(?:test-fixtures|(?:__)?fixtures(?:__)?)$/, reason: "test_fixture" },
];

/** The topmost test directory above each file, as an exclusion. */
function exclusions(media: readonly TrackedFile[]): Exclusion[] {
  const out = new Map<string, Exclusion>();
  for (const { path: p } of media) {
    const parts = p.split("/").slice(0, -1);
    for (let i = 0; i < parts.length; i++) {
      const hit = TEST_DIRS.find((t) => t.dir.test(parts[i] as string));
      if (!hit) continue;
      const glob = `${parts.slice(0, i + 1).join("/")}/**`;
      out.set(glob, { glob, reason: hit.reason });
      break;
    }
  }
  return [...out.values()].sort((a, b) => (a.glob < b.glob ? -1 : 1));
}

/** The category a file's own folder names, if its type allows it; else one from its type and name. */
function categoryOf(p: string): Category {
  const row = rowOf(p);
  const allowed = row?.categories ?? CATEGORIES;
  const folder = p.split("/").slice(0, -1).reverse().find((x) => (allowed as readonly string[]).includes(x));
  if (folder) return folder as Category;
  const name = p.slice(p.lastIndexOf("/") + 1).toLowerCase();
  if (allowed.includes("brand") && /logo|wordmark/.test(name)) return "brand";
  if (allowed.includes("icons") && (/icon/.test(name) || !allowed.includes("images"))) return "icons";
  return allowed.includes("images") ? "images" : (allowed[0] as Category);
}

/** `q-logo.png` as `Q logo`: the file's own name in words, which states nothing the name does not. */
function titleOf(p: string): string {
  const name = p.slice(p.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
  const words = name.split(/[-_\s]+/).filter((w) => w !== "").join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function initAssets(opts: InitOptions): InitResult {
  const { rootDir } = opts;
  const file = manifestPath(opts);
  const abs = path.join(rootDir, file);
  if (fs.existsSync(abs)) {
    throw new ManifestError([{ file, rule: "already-there", message: "this app has a media manifest. Edit it, then run `design-kit assets sync`; init never overwrites one." }]);
  }
  // A first read without the media root, which depends on the framework, which depends on the files.
  const sources = sourcesRoot(opts);
  const first = scanApp(rootDir, { mediaRoot: null, sources });
  const framework = opts.framework ?? detectFramework(rootDir, first.files);
  if (framework === null) {
    throw new ManifestError([{ file, rule: "no-framework", message: "cannot tell what kind of app this is from its config files. Name it with --framework (next, vite, expo, docusaurus, static, browser-extension, tauri-html or render-package)." }]);
  }
  const { files, media } = scanApp(rootDir, { mediaRoot: mediaRootOf(framework, opts), sources });

  const excluded = exclusions(media);
  const isExcluded = (p: string): boolean => excluded.some((e) => globToRegExp(e.glob).test(p));
  const managed = files
    .filter((f) => f.path.endsWith("/studio-manifest.json") && !isExcluded(f.path) && readJson(rootDir, f.path)?.["generated_by"] === "qontinui-studio")
    .map((f): ManagedDirectory => ({ directory: path.posix.dirname(f.path), manifest: f.path, format: "qontinui-studio" }));
  const own = media.filter((f) => f.kind === "file" && !isExcluded(f.path) && !managed.some((m) => f.path.startsWith(m.directory + "/")));
  const placedBy = frameworkPlaced(rootDir, framework, own, files);

  const entry = (p: string): Record<string, unknown> => {
    const font = rowOf(p)?.type === "font";
    const by = placedBy.get(p);
    return orderedEntry({
      path: p,
      category: categoryOf(p),
      title: titleOf(p),
      used_for: UNKNOWN,
      ...(font ? { family: UNKNOWN } : { alt: UNKNOWN }),
      ...(by !== undefined ? { required_by: by } : {}),
      ...hashOf(fs.readFileSync(path.join(rootDir, p))),
      origin: UNKNOWN,
      licence: UNKNOWN,
      ai_generated: null,
    });
  };
  const paths = own.map((f) => f.path).sort();
  const inFiles = paths.filter((p) => !placedBy.has(p));
  const inPlaced = paths.filter((p) => placedBy.has(p));
  const title = opts.title?.trim() || UNKNOWN;
  const doc = {
    schema_version: ASSETS_SCHEMA_VERSION,
    title,
    framework,
    identity: { logo: "undecided", stands_in: "The product's name as text" },
    files: inFiles.map(entry),
    framework_placed: inPlaced.map(entry),
    managed_elsewhere: managed,
    libraries: [],
    excluded,
  };
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, manifestText(doc));
  return {
    file,
    framework,
    files: inFiles.length,
    placed: inPlaced.length,
    next: [
      ...(title === UNKNOWN ? ["title: the product's name as a person reads it"] : []),
      'identity.logo: the logo\'s path, if the product has one; with "state": "in_use" when nobody decided it',
      ...(paths.length > 0 ? ["each file: used_for, alt or decorative, origin, licence and ai_generated, where a commit or a licence file shows them"] : []),
      ...(paths.some((p) => rowOf(p)?.type === "font") ? ["each font file: family, as the stylesheet spells it; no typeface finds a file without one"] : []),
      'libraries: each icon library and each hosted font the app loads; with "provider": "google-fonts" on a font that is loaded from there',
    ],
  };
}

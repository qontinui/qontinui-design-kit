/** Where an app keeps its media (D1): one media root per kind of app, and the originals in `design/sources/`. */
import fs from "node:fs";
import path from "node:path";
import { ManifestError } from "./findings.js";
import type { Category } from "./media-types.js";
import type { ManifestLocation } from "./manifest.js";
import type { Framework } from "./types.js";

/** The media root of each kind of app. A Tauri window with plain HTML has its own directory, named in `tauri.conf.json`. */
export const MEDIA_ROOTS: Readonly<Record<Exclude<Framework, "tauri-html">, string>> = {
  next: "public/media",
  vite: "public/media",
  expo: "assets/media",
  docusaurus: "static/media",
  static: "media",
  "browser-extension": "src/media",
  "render-package": "assets/media",
};

/** Where `tauri.conf.json` may sit. */
export const TAURI_CONFIGS = ["src-tauri/tauri.conf.json", "tauri.conf.json"] as const;

/** The directory a Tauri window loads its HTML from, relative to the app root; null when the config names none inside it. */
export function tauriFrontend(rootDir: string): { config: string; dir: string | null } | null {
  for (const config of TAURI_CONFIGS) {
    const file = path.join(rootDir, config);
    if (!fs.existsSync(file)) continue;
    let dist: unknown;
    try {
      const build = (JSON.parse(fs.readFileSync(file, "utf8")) as { build?: { frontendDist?: unknown } }).build;
      dist = build?.frontendDist;
    } catch {
      return { config, dir: null };
    }
    // `frontendDist` may also be a URL, which names no directory.
    if (typeof dist !== "string" || dist === "" || /^[a-z][a-z0-9+.-]*:/i.test(dist)) return { config, dir: null };
    const dir = path.posix.normalize(path.posix.join(path.posix.dirname(config), dist.replace(/\\/g, "/"))).replace(/\/$/, "");
    return { config, dir: dir === ".." || dir.startsWith("../") || dir.startsWith("/") ? null : dir };
  }
  return null;
}

/** The media root of an app, relative to its app root. */
export function mediaRootOf(framework: Framework, at: ManifestLocation): string {
  if (framework !== "tauri-html") return MEDIA_ROOTS[framework];
  const found = tauriFrontend(at.rootDir);
  if (found?.dir) return found.dir === "." ? "media" : `${found.dir}/media`;
  const file = found?.config ?? TAURI_CONFIGS[0];
  throw new ManifestError([
    {
      file,
      rule: "no-media-root",
      message: `the manifest says tauri-html, whose media root is media/ inside the directory build.frontendDist names, and ${found ? "that file names no directory inside the app" : "there is no such file"}. Set build.frontendDist, or correct framework in the manifest.`,
    },
  ]);
}

export const sourcesRoot = (at: ManifestLocation): string => `${at.designDir}/sources`;

/** Does `p` sit in the folder of `category`, in the media root or among the originals? */
export const inCategoryFolder = (p: string, category: Category, mediaRoot: string, sources: string): boolean =>
  p.startsWith(`${mediaRoot}/${category}/`) || p.startsWith(`${sources}/${category}/`);

/**
 * The media manifest, `design/assets.json` (plan D2, schema version 1): what
 * each media file of an app is, who made it, and whether it may be used. It is
 * written by hand (`design-kit assets init` writes the first one) and read by
 * `assets sync`, `assets check` and `compile`.
 *
 * Every path is relative to the app root (the directory that holds `design/`),
 * with `/` between its parts.
 */
import type { Category } from "./media-types.js";

export const ASSETS_SCHEMA_VERSION = 1;

/** The word for a fact nobody has recorded. In `ai_generated` the same fact is `null`. */
export const UNKNOWN = "unknown";

/** The kinds of app, each with one media root (D1). */
export const FRAMEWORKS = [
  "next",
  "vite",
  "expo",
  "docusaurus",
  "static",
  "browser-extension",
  "tauri-html",
  "render-package",
] as const;
export type Framework = (typeof FRAMEWORKS)[number];

/** Where a file comes from. */
export const ORIGINS = ["created", "generated", "licensed", "vendored", "unknown"] as const;
export type Origin = (typeof ORIGINS)[number];

/** The licence words that are not an SPDX id. */
export const LICENCE_WORDS = ["own", "commercial", "unknown"] as const;
/** `own`, `commercial` (with a `licence_note`), `unknown`, or an SPDX id such as `OFL-1.1`. */
export type Licence = string;

/**
 * Why a tracked media file is not part of the app's look. The list is closed.
 *
 * `published_page` is a finished page that another tool publishes into this
 * repo, with its own styles and its own record of its files. It ships, and the
 * tool changes its files without asking, so it has rules of its own
 * (`exclusions.ts`), and compiled.json does not count it.
 */
export const EXCLUDE_REASONS = ["test_fixture", "golden_frame", "research_output", "documentation_screenshot", "published_page"] as const;
export type ExcludeReason = (typeof EXCLUDE_REASONS)[number];

/** The manifests of another owner that design-kit can read. */
export const MANAGED_FORMATS = ["qontinui-studio"] as const;
export type ManagedFormat = (typeof MANAGED_FORMATS)[number];

export const LIBRARY_KINDS = ["icons", "font"] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

/** Where a hosted font is loaded from, when a reader can rely on getting the same font there. */
export const FONT_PROVIDERS = ["google-fonts"] as const;
export type FontProvider = (typeof FONT_PROVIDERS)[number];

/** One media file. */
export interface AssetFile {
  path: string;
  category: Category;
  /** What the file is to the product, for example `logo`. */
  role?: string;
  title: string;
  /** One plain sentence, or `unknown`. */
  used_for: string;
  /** The text alternative, or `unknown`. A file states this or `decorative: true`; a font states neither. */
  alt?: string;
  decorative?: true;
  /** Lowercase hex. `assets sync` fills it. */
  sha256: string;
  /** `assets sync` fills it. */
  bytes: number;
  origin: Origin;
  licence: Licence;
  /** The terms in plain words. Required with `commercial`. */
  licence_note?: string;
  /** The licence text that travels with the file, for example `OFL.txt` beside a font. */
  licence_file?: string;
  ai_generated: boolean | null;
  /** Where it came from: a URL, or the original in `design/sources/`. */
  source?: string;
  /** A font's family name, or `unknown`: how a typeface finds its file. Required on a font, refused on anything else. */
  family?: string;
}

/** A file a framework requires at a fixed path, so it stays outside the media root. */
export interface FrameworkPlacedFile extends AssetFile {
  /** What requires the path, in one sentence. */
  required_by: string;
}

/** A directory whose files another manifest owns. Nothing of it is copied into `assets.json`. */
export interface ManagedDirectory {
  directory: string;
  /** The other manifest. */
  manifest: string;
  format: ManagedFormat;
}

/** What ships without a file: an icon library, a hosted font. */
export interface Library {
  kind: LibraryKind;
  name: string;
  used_for: string;
  origin: Origin;
  licence: Licence;
  licence_note?: string;
  ai_generated: boolean | null;
  /** The family name. Required on a font, refused on anything else. */
  family?: string;
  /** Who hosts the font. Optional on a font, refused on anything else. */
  provider?: FontProvider;
}

export interface Exclusion {
  /** `*` inside one path part, `**` across parts, `?` one character. */
  glob: string;
  reason: ExcludeReason;
}

/**
 * The product's logo: the path of a declared file, with `state` when it ships
 * and nobody decided it; or `undecided`, with what stands in for it; or `none`,
 * with the reason.
 */
export type LogoIdentity =
  | { logo: string; state?: "in_use"; stands_in?: undefined; reason?: undefined }
  | { logo: "undecided"; stands_in: string; state?: undefined; reason?: undefined }
  | { logo: "none"; reason: string; state?: undefined; stands_in?: undefined };

export interface AssetsManifest {
  schema_version: typeof ASSETS_SCHEMA_VERSION;
  /** The product's name as a person reads it, or `unknown`. */
  title: string;
  framework: Framework;
  identity: LogoIdentity;
  files: AssetFile[];
  framework_placed: FrameworkPlacedFile[];
  managed_elsewhere: ManagedDirectory[];
  libraries: Library[];
  excluded: Exclusion[];
}

/** A repo with no app says so in its root `design/assets.json` (D8). */
export interface NoAppsManifest {
  schema_version: typeof ASSETS_SCHEMA_VERSION;
  apps: "none";
  reason: string;
}

export type AssetsDocument = AssetsManifest | NoAppsManifest;

export const isNoApps = (m: AssetsDocument): m is NoAppsManifest => "apps" in m;

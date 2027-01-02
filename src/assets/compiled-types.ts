/**
 * The shape of `design/compiled.json` (plan D3): the one file the Overview
 * reads. `design-kit compile` writes it beside the source, and `compile
 * --check` fails when it is not a fresh compile. coord (Rust) and the web
 * backend (Python) parse it.
 *
 * Every key below is always present. A fact that does not apply, or that
 * nobody recorded, is `null`, never a missing key and never the word
 * `unknown` in a free-text field. `origin` and `licence` keep the word
 * `unknown`, and `ai_generated` is `null` when it is not known.
 *
 * Lists whose order has no meaning are sorted by `path` (or `name`), by
 * UTF-16 code unit. `look.parts` and `look.main_colours` keep their order,
 * because it means something. There is no date: coord supplies the commit's.
 */
import type { GroupName } from "../source/schema.js";
import type { Category, MediaType } from "./media-types.js";
import type { ExcludeReason, FontProvider, Framework, Licence, LibraryKind, Origin } from "./types.js";

export const COMPILED_SCHEMA_VERSION = 1;

/**
 * - `decided`: somebody who may decide it stated it, or it follows from that;
 * - `in_use`: it ships, and nobody decided it;
 * - `undecided`: there is no value; `stands_in` says what shows instead;
 * - `none`: the product has no such part; `reason` says why.
 */
export const LOOK_STATES = ["decided", "in_use", "undecided", "none"] as const;
export type LookState = (typeof LOOK_STATES)[number];

/** The five parts of a look, in the order a page shows them. */
export const LOOK_PARTS = [
  { part: "logo", name: "Logo" },
  { part: "main_colours", name: "Main colours" },
  { part: "typeface", name: "Typeface" },
  { part: "interface_colours", name: "Interface colours" },
  { part: "code_typeface", name: "Code typeface" },
] as const;
export type LookPartId = (typeof LOOK_PARTS)[number]["part"];

export interface LookPart {
  part: LookPartId;
  /** The part in plain words. */
  name: string;
  /** As undecided as its least decided leaf. */
  state: LookState;
  /**
   * What the product uses: the logo's path, each colour's CSS, or the family
   * name. Empty when nothing is stated.
   */
  values: string[];
  /** The leaves the state was read from; empty for the logo, which is stated in `assets.json`. */
  leaves: string[];
  /** What shows in its place, in plain words. Set when the state is `in_use` or `undecided`, else null. */
  stands_in: string | null;
  /** Why there is no such part. Set when the state is `none`, else null. */
  reason: string | null;
}

export interface MainColour {
  /** The leaf, for example `color.brand.primary`. */
  path: string;
  name: string;
  used_for: string;
  state: LookState;
  /** The CSS value; null while the leaf has none. */
  value: string | null;
}

export interface Typeface {
  /** The leaf, for example `type.family.sans`. */
  path: string;
  part: "typeface" | "code_typeface";
  state: LookState;
  /** The first name of the stack; null while the leaf has no value. */
  family: string | null;
  /** The whole CSS stack. */
  value: string | null;
  /**
   * The declared font files of that family. Empty: no shipped font file names
   * it, because the app ships none, or a font file's family is not written or
   * is spelled differently.
   */
  files: string[];
  /** The library that supplies it, by name; null when none is declared. */
  library: string | null;
  /** What shows while there is no value (a platform typeface), else null. */
  stands_in: string | null;
}

export interface CompiledLeaf {
  path: string;
  group: GroupName;
  type: string | null;
  state: LookState;
  /** Who stands behind it, as the source spells it: `declared`, `resolved(...)`, `authored(...)`, `derived(...)`, `in_use(...)`, `undeclared`. */
  source: string;
  /** The value with every alias resolved; null while there is none. */
  value: unknown;
  /** Its CSS spelling; null for a leaf that has none (a budget, a state contract) or no value. */
  css: string | null;
  /** The platform keyword that shows while there is no value, else null. */
  stands_in: string | null;
  /** Why there is no value, else null. */
  reason: string | null;
}

/**
 * Where a file sits. `media_root` and `framework_placed` ship; `sources` (the
 * editable originals in `design/sources/`) never does; `managed_elsewhere`
 * ships and is described by another owner's manifest.
 */
export const PLACEMENTS = ["media_root", "sources", "framework_placed", "managed_elsewhere"] as const;
export type Placement = (typeof PLACEMENTS)[number];

/** One media file. This list alone decides whether a file may be served. */
export interface CompiledMedia {
  /** Relative to the app root, never leaving it. */
  path: string;
  placement: Placement;
  category: Category;
  type: MediaType;
  content_type: string;
  sha256: string;
  bytes: number;
  title: string | null;
  used_for: string | null;
  /** The text alternative; null for a decorative file, a font, and one nobody has written yet. */
  alt: string | null;
  decorative: boolean;
  origin: Origin;
  licence: Licence;
  licence_note: string | null;
  licence_file: string | null;
  ai_generated: boolean | null;
  role: string | null;
  source: string | null;
  /** A font's family. */
  family: string | null;
  /** What requires the path; only with `framework_placed`. */
  required_by: string | null;
  /** The manifest that owns the file; only with `managed_elsewhere`. */
  managed_by: string | null;
}

export interface CompiledLibrary {
  kind: LibraryKind;
  name: string;
  used_for: string | null;
  origin: Origin;
  licence: Licence;
  licence_note: string | null;
  ai_generated: boolean | null;
  family: string | null;
  /** Who hosts the font; null when the manifest does not say. */
  provider: FontProvider | null;
}

export interface CompiledExclusion {
  /** Never `published_page`: another tool changes those files, and `compile` does not count them. */
  reason: Exclude<ExcludeReason, "published_page">;
  /** How many tracked media files the manifest's globs leave out for this reason. */
  files: number;
}

export interface CompiledStyle {
  schema_version: typeof COMPILED_SCHEMA_VERSION;
  generated: string;
  /** The design source's own name. */
  name: string;
  /** The product's name from `assets.json`; null when none is recorded. */
  title: string | null;
  framework: Framework | null;
  /** False when the app has no `design/assets.json`: then the media lists are not known, rather than empty. */
  media_recorded: boolean;
  look: {
    parts: LookPart[];
    /** One to six, in the source's order. Empty: nobody named any. */
    main_colours: MainColour[];
    typefaces: Typeface[];
  };
  leaves: CompiledLeaf[];
  media: CompiledMedia[];
  libraries: CompiledLibrary[];
  excluded: CompiledExclusion[];
}

/**
 * The design-language source format: `design/language.dtcg.json`, a DTCG
 * (2025.10) interchange document with a `qontinui` `$extensions` block.
 *
 * Every leaf carries a `source` (plan D2): `declared`, `resolved(<package>@<ref>)`,
 * `authored(<notification_ref>)`, `derived(<rule>)`, `in_use(<repo>@<sha>)` or
 * `undeclared`. `undeclared` is a compile state, never a default. `in_use` says
 * that the value ships and nobody decided it: it carries the value, goes into
 * every output, and counts as not decided.
 */

/** The groups a source may carry. Anything else at the top level is an error. */
export const GROUPS = [
  "color",
  "type",
  "space",
  "layout",
  "motion",
  "states",
  "budgets",
  "thresholds",
  "imagery",
  "exceptions",
] as const;
export type GroupName = (typeof GROUPS)[number];

/** The groups the Phase 2 emitters turn into CSS/TS values. */
export const EMITTED_GROUPS: readonly GroupName[] = ["color", "type", "space", "layout", "motion"];

export type SourceKind = "declared" | "resolved" | "authored" | "derived" | "in_use" | "undeclared";

export interface Source {
  kind: SourceKind;
  /** `resolved`: `<package>@<ref>`; `authored`: the notification_ref; `derived`: the rule; `in_use`: `<repo>@<sha>`. */
  arg: string | null;
}

/** A source as the source file spells it: `declared`, `resolved(<package>@<ref>)`, ... */
export const sourceSpelling = (s: Source): string => (s.arg === null ? s.kind : `${s.kind}(${s.arg})`);

/** `$type` values the compiler knows how to render. */
export const VALUE_TYPES = [
  "color",
  "dimension",
  "duration",
  "cubicBezier",
  "fontFamily",
  "fontWeight",
  "number",
  "shadow",
  "string",
  "boolean",
] as const;
export type ValueType = (typeof VALUE_TYPES)[number];

/** A rule a leaf states instead of a literal (recorded `derived(rule)` with its inputs). */
export type DeriveSpec =
  | { rule: "modular-scale"; from: number; ratio: number; step: number; unit: string }
  | { rule: "spacing-multiple"; base: number; multiple: number; unit: string };

export interface Leaf {
  /** Dotted path, e.g. `color.role.surface`. */
  path: string;
  group: GroupName;
  type: ValueType | null;
  /** The DTCG `$value` (possibly an alias string `{a.b}`), or null for `undeclared` / unresolved `derived`. */
  value: unknown;
  source: Source;
  derive: DeriveSpec | null;
  /** Extra inputs an adapter used (e.g. the surface unit a resolved type scale was multiplied by). */
  inputs: Record<string, unknown> | null;
  /** Which way a threshold or budget is permissive (`$extensions.qontinui.bound`); absent: inferred from the leaf name. */
  bound?: "max" | "min" | "none";
  /** The viewport a budget is measured at (`$extensions.qontinui.viewport`, `budgets` group only). */
  viewport?: { width: number; height: number };
}

/** The groups an `import` entry may ask a package adapter for. */
export const IMPORT_GROUPS = [
  "color",
  "fontFamilies",
  "typeScale",
  "fontWeights",
  "lineHeights",
  "letterSpacings",
  "durations",
  "easings",
  "reducedMotion",
] as const;
export type ImportGroup = (typeof IMPORT_GROUPS)[number];

export interface ImportSpec {
  package: string;
  /** A git ref (sha, tag) to build the package at. Absent: the installed version. */
  ref: string | null;
  /** Which export groups to read. Absent: all of them. */
  groups: ImportGroup[] | null;
}

export interface CraftInputs {
  /** Pairs of colour paths [foreground, background] to check with the contrast band. */
  contrastPairs: [string, string][];
}

/** One entry of `$extensions.qontinui.main_colours`: a colour leaf, what people call it, and where it is used. */
export interface MainColourSpec {
  path: string;
  name: string;
  used_for: string;
}

/** A product names one to six main colours. */
export const MAX_MAIN_COLOURS = 6;

/** The parts of a look a source may say the product does not have (`$extensions.qontinui.without`). The logo is stated in `assets.json`. */
export const WITHOUT_PARTS = ["main_colours", "typeface", "interface_colours", "code_typeface"] as const;
export type WithoutPart = (typeof WITHOUT_PARTS)[number];
/** A key of `without`: a whole part, or one colour role, for an app that has buttons and no link. */
export type WithoutKey = WithoutPart | `color.role.${string}`;

export interface DesignSource {
  name: string;
  imports: ImportSpec[];
  craft: CraftInputs;
  /** The product's main colours, in order; null when the source has no list, which leaves them undecided. */
  mainColours: MainColourSpec[] | null;
  /** The parts and the colour roles this product does not have, each with the reason. */
  without: Partial<Record<WithoutKey, string>>;
  leaves: Leaf[];
}

/**
 * Identity values: hue and chroma anchors (every `color` leaf), type families,
 * imagery style. The compiler refuses `authored(...)` on them (plan D2).
 */
export function isIdentityPath(path: string): boolean {
  const under = (prefix: string): boolean => path === prefix || path.startsWith(prefix + ".");
  return under("color") || under("type.family") || under("imagery.style");
}

/** Is the leaf a colour? (`color` itself is the anchor an import leaves when a package exports no colours.) */
export const isColourPath = (path: string): boolean => path === "color" || path.startsWith("color.");

/** The policy clause an identity refusal names. */
export const IDENTITY_CLAUSE = "ux-priorities/style-is-resolved-from-the-tenants-declared-visual-system";

export class SourceError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(problems.join("\n"));
    this.name = "SourceError";
    this.problems = problems;
  }
}

/**
 * The look of a product as the Overview shows it (plan D3): five parts, each
 * as undecided as its least decided leaf, the main colours, the typefaces, and
 * every leaf with its value and state.
 */
import type { Library, LogoIdentity } from "../assets/types.js";
import {
  LOOK_PARTS,
  type CompiledLeaf,
  type CompiledMedia,
  type CompiledStyle,
  type LookPart,
  type LookPartId,
  type LookState,
  type MainColour,
  type Typeface,
} from "../assets/compiled-types.js";
import { isColourPath, sourceSpelling, type DesignSource, type Leaf, type WithoutKey, type WithoutPart } from "../source/schema.js";
import { aliasTarget } from "../source/value.js";
import type { Entry } from "./model.js";
import { COLOR_ROLES } from "./roles.js";
import type { UndeclaredEntry } from "./state.js";

const isRole = (path: string): path is `color.role.${string}` => path.startsWith("color.role.");
const isFamily = (path: string): boolean => path === "type.family" || path.startsWith("type.family.");
/** The families a product sets code in. Every other family is its typeface. */
const CODE_FAMILIES = ["type.family.mono", "type.family.code"];

/**
 * The part a leaf counts toward, or null for one that is not about the five
 * parts. A main colour that is not also a role counts toward the main colours
 * alone; every other colour is an interface colour, so that a colour nobody
 * decided always counts somewhere.
 */
function partOf(path: string, main: ReadonlySet<string>): WithoutPart | null {
  if (isColourPath(path)) return main.has(path) && !isRole(path) ? "main_colours" : "interface_colours";
  if (isFamily(path)) return CODE_FAMILIES.some((p) => path === p || path.startsWith(p + ".")) ? "code_typeface" : "typeface";
  return null;
}

/** A role and its `-hover` and `-active` shades: who has no button has no hovered button. */
const baseRole = (path: string): string => path.replace(/-(hover|active)$/, "");

/** Why the product has nothing that this path is for, or undefined when the source does not say so. */
export function absenceOf(source: Pick<DesignSource, "mainColours" | "without">): (path: string) => string | undefined {
  const main = new Set((source.mainColours ?? []).map((c) => c.path));
  return (path) => {
    const role = baseRole(path);
    const part = partOf(path, main);
    return (isRole(role) ? source.without[role] : undefined) ?? (part === null ? undefined : source.without[part]);
  };
}

/**
 * What only the merged source can answer: each main colour names a colour of
 * this source, and a part the product is said not to have carries no value.
 * Returns the problems; an empty list is a look that can be stated.
 */
export function checkLook(source: Pick<DesignSource, "mainColours" | "without">, leaves: readonly Leaf[], entries: readonly Entry[]): string[] {
  const problems: string[] = [];
  const byLeaf = new Map(leaves.map((l) => [l.path, l]));
  const byEntry = new Map(entries.filter((e) => e.origin === "leaf").map((e) => [e.path, e]));
  const roles = new Set(COLOR_ROLES.map((r) => `color.role.${r.name}`));
  for (const c of source.mainColours ?? []) {
    if (!byLeaf.has(c.path) && !roles.has(c.path)) {
      problems.push(`main_colours: ${c.path} names no colour of this source or of the packages it imports`);
      continue;
    }
    const type = byEntry.get(c.path)?.type ?? null;
    if (byEntry.has(c.path) && type !== "color") problems.push(`main_colours: ${c.path} is ${type ?? "untyped"}, not a colour`);
  }
  const main = new Set((source.mainColours ?? []).map((c) => c.path));
  for (const part of Object.keys(source.without) as WithoutKey[]) {
    if (isRole(part)) {
      if (!roles.has(part)) problems.push(`without.${part}: no such colour role; the roles are ${COLOR_ROLES.map((r) => r.name).join(", ")}`);
      const listed = [...main].find((p) => baseRole(p) === part);
      if (listed !== undefined) problems.push(`without.${part}: the source also lists ${listed} in main_colours; keep one of the two`);
    }
    const stated = leaves.filter((l) => l.source.kind !== "undeclared" && (baseRole(l.path) === part || partOf(l.path, main) === part)).map((l) => l.path);
    if (stated.length > 0) problems.push(`without.${part}: the source says the product has none, and states ${stated.slice(0, 3).join(", ")}${stated.length > 3 ? ` and ${stated.length - 3} more` : ""}`);
  }
  if (source.without.interface_colours !== undefined) {
    for (const p of main) if (isRole(p)) problems.push(`without.interface_colours: main_colours lists ${p}, which is an interface colour; keep one of the two`);
  }
  return problems;
}

/**
 * What a leaf's own source says of it. An `authored` leaf without a ref is a
 * draft nobody was told of (the report's `unverified_provenance`): it ships,
 * and nobody decided it.
 */
function ownState({ kind, arg }: Leaf["source"]): LookState {
  if (kind === "undeclared") return "undecided";
  return kind === "in_use" || (kind === "authored" && arg === null) ? "in_use" : "decided";
}

const RANK: Readonly<Record<LookState, number>> = { none: 0, decided: 1, in_use: 2, undecided: 3 };
const least = (states: readonly LookState[]): LookState => states.reduce<LookState>((a, b) => (RANK[b] > RANK[a] ? b : a), "none");

/** Every alias inside a value: the value itself, or a field or layer of a composite one. */
function aliasesIn(value: unknown): string[] {
  const whole = aliasTarget(value);
  if (whole !== null) return [whole];
  if (Array.isArray(value)) return value.flatMap(aliasesIn);
  if (typeof value === "object" && value !== null) return Object.values(value).flatMap(aliasesIn);
  return [];
}

/**
 * Each leaf's state. A leaf that takes its value from another is as undecided
 * as that one: a role declared as `{color.brand}` is not decided while nobody
 * decided the brand colour.
 */
function leafStates(leaves: readonly Leaf[]): (path: string) => LookState {
  const byLeaf = new Map(leaves.map((l) => [l.path, l]));
  const known = new Map<string, LookState>();
  const stateOf = (path: string, trail: readonly string[]): LookState => {
    const done = known.get(path);
    if (done !== undefined) return done;
    const leaf = byLeaf.get(path);
    // An alias to nothing, or a cycle, is refused before this runs in every group that emits a value.
    if (!leaf || trail.includes(path)) return "undecided";
    const state = least([ownState(leaf.source), ...aliasesIn(leaf.value).map((p) => stateOf(p, [...trail, path]))]);
    known.set(path, state);
    return state;
  };
  return (path) => stateOf(path, []);
}

/** The first name of a CSS font stack, without its quotes. */
export function firstFamily(stack: string): string {
  const m = /^\s*(?:"([^"]*)"|'([^']*)'|([^,]*))/.exec(stack);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? stack).trim();
}

export const sameFamily = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What the state of a leaf is read from. */
export interface LeafInput {
  source: Pick<DesignSource, "mainColours" | "without">;
  leaves: readonly Leaf[];
  entries: readonly Entry[];
  undeclared: readonly UndeclaredEntry[];
}

export interface LookInput extends LeafInput {
  /** `identity` of the manifest; null when the app has none. */
  identity: LogoIdentity | null;
  media: readonly CompiledMedia[];
  libraries: readonly Library[];
}

const byPath = <T extends { path: string }>(a: T, b: T): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** A whole-value alias followed to its value, for a group the emitters do not render. */
function followed(leaf: Leaf, byLeaf: ReadonlyMap<string, Leaf>): unknown {
  let value = leaf.value;
  for (let hops = 0; hops <= byLeaf.size; hops++) {
    const next = aliasTarget(value);
    const target = next === null ? undefined : byLeaf.get(next);
    if (!target) return value;
    value = target.value;
  }
  return value;
}

/** Every leaf, and every value the kit needs that the source does not state, with its state. */
function compiledLeaves(input: LeafInput): CompiledLeaf[] {
  const { source, leaves, entries, undeclared } = input;
  const byEntry = new Map(entries.map((e) => [e.path, e]));
  const byLeaf = new Map(leaves.map((l) => [l.path, l]));
  const why = new Map(undeclared.map((u) => [u.path, u.reason]));
  const stateOf = leafStates(leaves);
  const without = absenceOf(source);
  const noValue = (path: string, group: CompiledLeaf["group"], type: string | null): CompiledLeaf => {
    const absent = without(path);
    const shown = byEntry.get(path);
    return {
      path,
      group,
      type: type ?? shown?.type ?? null,
      state: absent === undefined ? "undecided" : "none",
      source: "undeclared",
      value: null,
      css: null,
      stands_in: absent === undefined ? (shown?.css ?? null) : null,
      reason: absent ?? why.get(path) ?? null,
    };
  };
  const out = leaves.map((l): CompiledLeaf => {
    if (l.source.kind === "undeclared") return noValue(l.path, l.group, l.type);
    const e = byEntry.get(l.path);
    return {
      path: l.path,
      group: l.group,
      type: e?.type ?? l.type,
      state: stateOf(l.path),
      source: sourceSpelling(l.source),
      value: e ? e.value : followed(l, byLeaf),
      css: e ? e.resolvedCss : null,
      stands_in: null,
      reason: null,
    };
  });
  // What the source does not state: every undeclared value, and every role the product does not have.
  const fellBack = entries.filter((e) => e.origin === "system-fallback" && baseRole(e.path) === e.path).map((e) => e.path);
  for (const p of new Set([...undeclared.map((u) => u.path), ...fellBack])) {
    if (!byLeaf.has(p)) out.push(noValue(p, p.split(".")[0] as CompiledLeaf["group"], null));
  }
  return out.sort(byPath);
}

/** The source's main colours in its order, each with its value and its resolved state. */
function mainColoursIn(source: LookInput["source"], leaves: readonly CompiledLeaf[]): MainColour[] {
  const byLeaf = new Map(leaves.map((l) => [l.path, l]));
  return (source.mainColours ?? []).map((c): MainColour => {
    const l = byLeaf.get(c.path) as CompiledLeaf;
    return { path: c.path, name: c.name, used_for: c.used_for, state: l.state, value: l.css };
  });
}

/** The same for the report and the style guide, so that all three files say the same of a colour. */
export const mainColoursOf = (input: LeafInput): MainColour[] => mainColoursIn(input.source, compiledLeaves(input));

/** What shows in place of an undecided part, in the words a reader of the Overview gets. */
function standsIn(part: LookPartId, state: LookState, leaves: readonly CompiledLeaf[], interfaceHasValues: boolean): string | null {
  if (state !== "in_use" && state !== "undecided") return null;
  const some = leaves.some((l) => l.css !== null);
  const families = [...new Set(leaves.filter((l) => l.state === "in_use" && l.css !== null).map((l) => firstFamily(l.css as string)))];
  switch (part) {
    case "typeface":
    case "code_typeface": {
      if (state === "in_use") return families.join(", ");
      const device = part === "typeface" ? "the device's own typeface" : "the device's own code typeface";
      return some ? `${device} where none is decided` : device;
    }
    case "interface_colours":
      if (state === "in_use") return "the colours in use today";
      return some ? "the device's own colours where none is decided" : "the device's own colours";
    default:
      if (state === "in_use") return "the colours in use today";
      return interfaceHasValues ? "the interface colours" : "the device's own colours";
  }
}

function logoPart(name: string, identity: LogoIdentity | null): LookPart {
  // One literal, so the logo's keys come in the order of the other parts'.
  const say = (state: LookState, values: string[], stands_in: string | null, reason: string | null): LookPart => ({ part: "logo", name, state, values, leaves: [], stands_in, reason });
  if (identity === null) return say("undecided", [], "the product's name as text", null);
  if (identity.logo === "undecided") return say("undecided", [], identity.stands_in ?? null, null);
  if (identity.logo === "none") return say("none", [], null, identity.reason ?? null);
  if (identity.state === "in_use") return say("in_use", [identity.logo], "the logo in use today", null);
  return say("decided", [identity.logo], null, null);
}

/** `look` and `leaves` of `design/compiled.json`. */
export function lookOf(input: LookInput): Pick<CompiledStyle, "look" | "leaves"> {
  const leaves = compiledLeaves(input);
  const byLeaf = new Map(leaves.map((l) => [l.path, l]));
  const main = new Set((input.source.mainColours ?? []).map((c) => c.path));
  const interfaceHasValues = leaves.some((l) => isColourPath(l.path) && l.css !== null);

  const parts = LOOK_PARTS.map(({ part, name }): LookPart => {
    if (part === "logo") return logoPart(name, input.identity);
    const reason = input.source.without[part];
    if (reason !== undefined) return { part, name, state: "none", values: [], leaves: [], stands_in: null, reason };
    // The main colours are judged in the order the source lists them, roles included.
    const own =
      part === "main_colours"
        ? (input.source.mainColours ?? []).map((c) => byLeaf.get(c.path) as CompiledLeaf)
        : leaves.filter((l) => partOf(l.path, main) === part);
    const state = own.length === 0 ? "undecided" : least(own.map((l) => l.state));
    const css = own.filter((l) => l.css !== null).map((l) => l.css as string);
    const isType = part === "typeface" || part === "code_typeface";
    return {
      part,
      name,
      state,
      values: isType ? [...new Set(css.map(firstFamily))] : css,
      leaves: own.map((l) => l.path),
      stands_in: standsIn(part, state, own, interfaceHasValues),
      // Every colour role is one the product does not have, each with its own reason.
      reason: state === "none" ? [...new Set(own.map((l) => l.reason))].join(" ") : null,
    };
  });

  const typefaces = leaves
    .filter((l) => isFamily(l.path) && l.state !== "none")
    .map((l): Typeface => {
      const family = l.css === null ? null : firstFamily(l.css);
      const files = family === null ? [] : input.media.filter((m) => m.family !== null && m.placement !== "sources" && sameFamily(m.family, family)).map((m) => m.path);
      const library = family === null ? undefined : input.libraries.find((x) => x.family !== undefined && sameFamily(x.family, family));
      return {
        path: l.path,
        part: partOf(l.path, main) === "code_typeface" ? "code_typeface" : "typeface",
        state: l.state,
        family,
        value: l.css,
        files,
        library: library?.name ?? null,
        stands_in: l.stands_in,
      };
    });

  return { look: { parts, main_colours: mainColoursIn(input.source, leaves), typefaces }, leaves };
}

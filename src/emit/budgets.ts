import { BANDS } from "../craft/arithmetic.js";
import { ANY, BUDGET_REGISTERS, isRoleId, parseBudgetKey, type BudgetRegister, type Viewport } from "../source/budget-key.js";
import type { Leaf } from "../source/schema.js";
import { boundOf, checkVersion, sourceOf, stageOf, type Bound, type Evidence, type Stage, type ThresholdSource } from "../threshold/stage.js";
import { GENERATED_HEADER } from "./names.js";

export interface ThresholdEntry {
  /** The leaf path (or, for a craft band, `craft.<band>.<min|max>`). */
  check: string;
  /** The bound's value; null when `undeclared`. Never 0 for an unknown. */
  value: unknown;
  bound: Bound;
  source: ThresholdSource;
  /** The leaf's own source spelling: `declared`, `authored(<ref>)`, `derived(craft-band)`, `undeclared`. */
  source_detail: string;
  /** A hash of the check's name and value; null when `undeclared`. */
  check_version: string | null;
  stage: Stage;
  /** Budget rows only: the family (`density`, `first_viewport`, ...; `craft` for a craft band). */
  family?: string;
  /** Budget rows only: the leaf name, e.g. `min_records_visible` (for a craft band, `<band>.<min|max>`). */
  measure?: string;
  /** Budget rows only: the register the row holds for, or `*` for every register. */
  register?: BudgetRegister | typeof ANY;
  /** Budget rows only: the audience role the row holds for, or `*` for every role. */
  role?: string;
  /** The viewport the budget is measured at: the row's own, or the one it inherits (see `viewport_from`). */
  viewport?: Viewport;
  /** Set when the viewport is inherited: the check of the less specific row it came from. */
  viewport_from?: string;
  /** Why an `undeclared` row has no value, when the source says. */
  reason?: string;
}

/**
 * The imagery thresholds `domain_spec/visual-system` lists as undeclared. A
 * source that states none of them still emits each as `undeclared`, so a check
 * that needs one reads UNKNOWN by construction. A source states one itself
 * (declared, or `undeclared` with a reason) to replace the default entry.
 */
export const UNDECLARED_IMAGERY_THRESHOLDS = [
  "imagery.threshold.image_resolution_sufficient.min_effective",
  "imagery.threshold.image_palette_within.max_delta_e",
] as const;

function spelling(l: Leaf): string {
  return l.source.arg === null ? l.source.kind : `${l.source.kind}(${l.source.arg})`;
}

function entryFor(l: Leaf, ev: Evidence): ThresholdEntry {
  const source = sourceOf(l.source.kind);
  const undeclared = source === "undeclared";
  const value = undeclared ? null : l.value;
  // A viewport is part of what the bound means ("15 at 1920x1080"), so it is
  // part of the check: moving it changes check_version and returns the row to
  // draft. A row with no viewport hashes its value alone, as before.
  const version = undeclared ? null : checkVersion(l.path, l.viewport ? { value, viewport: l.viewport } : value);
  const reason = undeclared && typeof l.inputs?.["reason"] === "string" ? (l.inputs["reason"] as string) : null;
  return {
    check: l.path,
    value,
    bound: boundOf(l.path, l.bound),
    source,
    source_detail: spelling(l),
    check_version: version,
    stage: stageOf(source, version ?? "", ev),
    ...keyOf(l.path),
    ...(l.viewport ? { viewport: l.viewport } : {}),
    ...(reason !== null ? { reason } : {}),
  };
}

/** The key fields of a budget row; nothing for a path outside `budgets` (the parser has refused a malformed one). */
function keyOf(path: string): Pick<ThresholdEntry, "family" | "measure" | "register" | "role"> {
  if (!path.startsWith("budgets.")) return {};
  const key = parseBudgetKey(path);
  if (typeof key === "string") return {};
  return { family: key.family, measure: key.measure, register: key.register, role: key.role };
}

/** The craft bands as `draft` thresholds of the budget group (plan D5). */
function craftEntries(ev: Evidence): ThresholdEntry[] {
  const out: ThresholdEntry[] = [];
  for (const [name, band] of Object.entries(BANDS)) {
    const edges: [string, number | null, Bound][] = [
      ["min", band.min, "min"],
      ["max", band.max, "max"],
    ];
    for (const [edge, value, bound] of edges) {
      if (value === null) continue;
      const check = `craft.${name}.${edge}`;
      const version = checkVersion(check, value);
      out.push({
        check,
        value,
        bound,
        source: "draft",
        source_detail: "derived(craft-band)",
        check_version: version,
        stage: stageOf("draft", version, ev),
        family: "craft",
        measure: `${name}.${edge}`,
        register: ANY,
        role: ANY,
      });
    }
  }
  return out;
}

const byCheck = (a: ThresholdEntry, b: ThresholdEntry): number => (a.check < b.check ? -1 : a.check > b.check ? 1 : 0);

export interface BudgetFiles {
  budgets: ThresholdEntry[];
  thresholds: ThresholdEntry[];
}

/**
 * A keyed row that states no viewport is measured where the row it overrides
 * is: it inherits the viewport of its register's row (every role), else of the
 * `*` row. An absent viewport is unspecified, not a different one. The
 * inherited viewport enters `check_version` like a stated one, so moving the
 * parent's viewport moves the override's check too. Unkeyed rows inherit
 * nothing, so their hash is unchanged.
 */
function inheritViewports(budgets: ThresholdEntry[], ev: Evidence): void {
  const row = (family: string, measure: string, register: string, role: string): ThresholdEntry | undefined =>
    budgets.find((e) => e.family === family && e.measure === measure && (e.register ?? ANY) === register && (e.role ?? ANY) === role);
  for (const e of budgets) {
    if (e.viewport || e.family === undefined || e.measure === undefined) continue;
    const chain: [string, string][] = [];
    if ((e.role ?? ANY) !== ANY) chain.push([e.register ?? ANY, ANY]);
    if ((e.register ?? ANY) !== ANY) chain.push([ANY, ANY]);
    for (const [register, role] of chain) {
      const parent = row(e.family, e.measure, register, role);
      if (!parent?.viewport) continue;
      e.viewport = parent.viewport;
      e.viewport_from = parent.viewport_from ?? parent.check;
      if (e.source !== "undeclared") {
        const version = checkVersion(e.check, { value: e.value, viewport: e.viewport });
        e.check_version = version;
        e.stage = stageOf(e.source, version, ev);
      }
      break;
    }
  }
}

export function budgetEntries(leaves: Leaf[], ev: Evidence): BudgetFiles {
  const budgets = leaves.filter((l) => l.group === "budgets").map((l) => entryFor(l, ev));
  // Register rows first, so a role row inherits through its register row's own (possibly inherited) viewport.
  inheritViewports(budgets.filter((e) => (e.role ?? ANY) === ANY), ev);
  inheritViewports(budgets, ev);
  budgets.push(...craftEntries(ev));
  const stated = new Set(leaves.map((l) => l.path));
  const thresholds = leaves
    .filter((l) => l.group === "thresholds" || (l.group === "imagery" && l.path.startsWith("imagery.threshold.")))
    .map((l) => entryFor(l, ev));
  for (const p of UNDECLARED_IMAGERY_THRESHOLDS) {
    if (stated.has(p)) continue;
    thresholds.push({ check: p, value: null, bound: boundOf(p, undefined), source: "undeclared", source_detail: "undeclared", check_version: null, stage: "undeclared" });
  }
  return { budgets: budgets.sort(byCheck), thresholds: thresholds.sort(byCheck) };
}

const specificity = (e: ThresholdEntry): number => (e.role !== undefined && e.role !== ANY ? 2 : e.register !== undefined && e.register !== ANY ? 1 : 0);

/**
 * The budget rows that hold for one register and one role: for each family and
 * leaf, the most specific row that applies (the role's row for that register,
 * else the register's row, else the `*` row). A row keyed to another register
 * or another role never applies. Pass `*` as the role to read only the rows
 * that hold for every role of the register.
 */
export function effectiveBudgets(entries: readonly ThresholdEntry[], register: BudgetRegister, role: string = ANY): ThresholdEntry[] {
  // A misspelt register would silently match only the `*` rows; refuse it, as the parser does.
  if (!(BUDGET_REGISTERS as readonly string[]).includes(register)) {
    throw new Error(`effectiveBudgets: ${JSON.stringify(register)} is not a register; one of ${BUDGET_REGISTERS.join(", ")}`);
  }
  if (role !== ANY && !isRoleId(role)) {
    throw new Error(`effectiveBudgets: ${JSON.stringify(role)} is not a role id (lowercase, starting with a letter: letters, digits, - and _) or "*"`);
  }
  const best = new Map<string, ThresholdEntry>();
  for (const e of entries) {
    if (e.family === undefined || e.measure === undefined) continue;
    const r = e.register ?? ANY;
    const ro = e.role ?? ANY;
    if (r !== ANY && r !== register) continue;
    if (ro !== ANY && ro !== role) continue;
    const id = `${e.family}\u0000${e.measure}`;
    const held = best.get(id);
    if (held === undefined || specificity(e) > specificity(held)) best.set(id, e);
  }
  return [...best.values()].sort(byCheck);
}

/** `design-budgets.json`: the density budget and first-viewport counts, with the craft bands. */
export function emitBudgets(entries: ThresholdEntry[]): string {
  return JSON.stringify({ schema: 1, generated: GENERATED_HEADER, budgets: entries }, null, 2) + "\n";
}

/** `visual-system.thresholds.json`: per D5, each threshold carries value, source, check_version and stage. */
export function emitThresholds(entries: ThresholdEntry[]): string {
  return JSON.stringify({ schema: 1, generated: GENERATED_HEADER, thresholds: entries }, null, 2) + "\n";
}

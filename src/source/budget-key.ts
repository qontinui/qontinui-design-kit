/**
 * The key grammar of the `budgets` group (plan
 * `2026-11-21-design-kit-compiler-gaps-and-the-unrequired-design-guide-check`
 * Phase 12): a budget row may be keyed by the register of the screen it bounds
 * and, below that, by an audience role.
 *
 *     budgets.<family>.<leaf>                    every register, every role (`*`, `*`)
 *     budgets.<family>.<register>.<leaf>         that register, every role
 *     budgets.<family>.<register>.<role>.<leaf>  that register, that role
 *
 * A more specific row overrides a less specific one for the same family and
 * leaf: role over register over `*`. The leaf name keeps saying which way the
 * bound is permissive (`max_*` / `min_*`, or an explicit `bound`).
 *
 * The parser refuses a segment that is not a register where a register must
 * be, so a misspelt register (`operations`) is an error rather than a row that
 * silently holds for nobody.
 */

/** The design loop's brief registers (`design-loop` SKILL.md, the brief's `register` field). */
export const BUDGET_REGISTERS = ["operate", "read", "persuade", "experience"] as const;
export type BudgetRegister = (typeof BUDGET_REGISTERS)[number];

/** An audience role id: lowercase, starting with a letter, then letters, digits, `-` or `_`. */
const ROLE_RE = /^[a-z][a-z0-9_-]*$/;

/** Whether `role` is a role id the parser would accept as a key. */
export function isRoleId(role: unknown): role is string {
  return typeof role === "string" && ROLE_RE.test(role);
}

/**
 * Families the compiler consumes itself (`budgets.shell.max_pinned_share` makes
 * the `short` condition in `conditions.css`). A keyed row there would never be
 * read, so the parser refuses one.
 */
export const UNKEYED_FAMILIES = ["shell"] as const;

/** The wildcard a row with no register or no role carries. */
export const ANY = "*";

export interface BudgetKey {
  /** The budget family, e.g. `density`, `first_viewport`, `shell`. */
  family: string;
  /** The register the row holds for, or `*` for every register. */
  register: BudgetRegister | typeof ANY;
  /** The audience role the row holds for, or `*` for every role. */
  role: string;
  /** The leaf name, e.g. `min_records_visible`. */
  measure: string;
}

/**
 * Read a `budgets.*` path into its key. Returns a problem string instead when
 * the path does not fit the grammar. `path` is the dotted leaf path, group first.
 */
export function parseBudgetKey(path: string): BudgetKey | string {
  const segs = path.split(".");
  if (segs[0] !== "budgets") return `${path}: not a budgets path`;
  if (segs.length < 3) return `leaf ${path}: a budget sits in a family (budgets.<family>.<leaf>)`;
  const family = segs[1] as string;
  const measure = segs[segs.length - 1] as string;
  const middle = segs.slice(2, -1);
  if (middle.length > 2) {
    return `leaf ${path}: a budget is keyed by at most a register and a role (budgets.<family>[.<register>[.<role>]].<leaf>); found ${middle.length} keys`;
  }
  const [register, role] = middle;
  if (middle.length > 0 && (UNKEYED_FAMILIES as readonly string[]).includes(family)) {
    return `leaf ${path}: the ${family} family is read by the compiler itself at its unkeyed path (budgets.${family}.${measure}), so a register or role key there would be accepted and never applied; state it unkeyed`;
  }
  if (register !== undefined && !(BUDGET_REGISTERS as readonly string[]).includes(register)) {
    return `leaf ${path}: ${JSON.stringify(register)} is not a register; the segment after the family is one of ${BUDGET_REGISTERS.join(", ")} (or omit it for every register)`;
  }
  if (role !== undefined && !ROLE_RE.test(role)) {
    return `leaf ${path}: ${JSON.stringify(role)} is not a role id (lowercase, starting with a letter: letters, digits, - and _)`;
  }
  return { family, register: (register as BudgetRegister | undefined) ?? ANY, role: role ?? ANY, measure };
}

/** A viewport a budget is measured at, from `$extensions.qontinui.viewport` (`"<width>x<height>"`, CSS px). */
export interface Viewport {
  width: number;
  height: number;
}

const VIEWPORT_RE = /^([1-9][0-9]{0,4})x([1-9][0-9]{0,4})$/;

/** Parse `"1920x1080"`. Returns a problem string for anything else. */
export function parseViewport(dotted: string, raw: unknown): Viewport | string {
  if (typeof raw !== "string") return `leaf ${dotted}: viewport must be a string "<width>x<height>" in CSS px, e.g. "1920x1080"`;
  const m = VIEWPORT_RE.exec(raw.trim());
  if (!m) return `leaf ${dotted}: viewport ${JSON.stringify(raw)} is not "<width>x<height>" in positive whole CSS px, e.g. "1920x1080"`;
  return { width: Number(m[1]), height: Number(m[2]) };
}

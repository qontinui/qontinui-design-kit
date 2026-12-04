/**
 * `design-kit diff --base <ref>` (plan D6): a loosening is marked, never
 * failed. Every budget or threshold whose bound moved toward permissive is
 * listed as a `LOOSENED` line. The moved check's `check_version` changes, which
 * returns it to `draft` (plan D5). The verb exits 0 whatever it finds.
 */
import type { ThresholdEntry } from "../emit/budgets.js";

export interface Move {
  kind: "LOOSENED" | "MOVED";
  check: string;
  from: string;
  to: string;
  note?: string;
}

const show = (v: unknown): string => (v === null || v === undefined ? "undeclared" : String(v));

/**
 * Compare the base's entries with the current ones. A `max` bound that rose, a
 * `min` bound that fell, a bound that was removed or withdrawn (undeclared) is
 * `LOOSENED`. A change in a bound with no declared direction is `MOVED`: it
 * cannot be called permissive or strict, so it is listed and not claimed, and
 * so is a budget whose value held while its viewport moved. A NEW register- or
 * role-keyed row more permissive than the base row it overrides for that
 * screen is `LOOSENED` too: the screen's bound moved although no check did.
 */
export function compareBounds(base: readonly ThresholdEntry[], now: readonly ThresholdEntry[]): Move[] {
  const current = new Map(now.map((e) => [e.check, e]));
  const before = new Map(base.map((e) => [e.check, e]));
  const moves: Move[] = [];
  for (const b of base) {
    if (b.value === null || b.value === undefined) continue;
    const n = current.get(b.check);
    const bound = b.bound;
    if (n === undefined || n.value === null || n.value === undefined) {
      if (bound !== "none") moves.push({ kind: "LOOSENED", check: b.check, from: show(b.value), to: n === undefined ? "removed" : "undeclared" });
      continue;
    }
    // A bound at another viewport is another bound ("15 at 1080p" is not "15 at 4K"),
    // and which one is looser depends on the measure, so it is listed, not claimed,
    // whatever the value did.
    if (showViewport(b) !== showViewport(n)) {
      // A row that inherits its viewport moves when its parent's does: say so, or
      // a reader hunts for an edit to this row that is not there.
      const inherited = n.viewport_from ?? b.viewport_from;
      moves.push(viewportMove(b.check, b, n, bound, inherited ? `viewport changed; inherited from ${inherited}` : "viewport changed"));
      continue;
    }
    if (n.value === b.value) continue;
    if (typeof b.value === "number" && typeof n.value === "number" && bound !== "none") {
      const looser = bound === "max" ? n.value > b.value : n.value < b.value;
      if (looser) moves.push({ kind: "LOOSENED", check: b.check, from: show(b.value), to: show(n.value) });
      continue;
    }
    moves.push({ kind: "MOVED", check: b.check, from: show(b.value), to: show(n.value), note: "direction not declared" });
  }
  // A register- or role-keyed row that is new overrides a row the base already
  // resolved for that screen. When it is more permissive than that row, the
  // screen's bound loosened, even though no existing check moved.
  // An undeclared override withdraws the bound for that screen; one at another
  // viewport cannot be compared with its parent, so it is listed, not claimed.
  for (const n of now) {
    if (before.has(n.check) || n.family === undefined || n.measure === undefined || n.bound === "none") continue;
    const parent = overriddenRow(base, n);
    if (parent === null || parent.bound === "none") continue;
    const note = `new override of ${parent.check}`;
    if (n.value === null || n.value === undefined) {
      moves.push({ kind: "LOOSENED", check: n.check, from: show(parent.value), to: "undeclared", note });
      continue;
    }
    if (showViewport(parent) !== showViewport(n)) {
      moves.push(viewportMove(n.check, parent, n, n.bound, `${note}; viewport differs from it`));
      continue;
    }
    if (typeof n.value !== "number" || typeof parent.value !== "number" || parent.bound !== n.bound) continue;
    const looser = n.bound === "max" ? n.value > parent.value : n.value < parent.value;
    if (looser) moves.push({ kind: "LOOSENED", check: n.check, from: show(parent.value), to: show(n.value), note });
  }
  return moves.sort((a, b) => (a.check < b.check ? -1 : a.check > b.check ? 1 : 0));
}

/**
 * A bound whose viewport changed. Two different stated viewports cannot be
 * compared, so that is `MOVED`. When only one side states a viewport, the
 * value still moved in a direction, and a move toward permissive is claimed
 * `LOOSENED` (a lowered floor stays a lowered floor whether or not a viewport
 * was added or dropped beside it).
 */
function viewportMove(check: string, from: ThresholdEntry, to: ThresholdEntry, bound: ThresholdEntry["bound"], note: string): Move {
  const moved = { check, from: `${show(from.value)} at ${showViewport(from)}`, to: `${show(to.value)} at ${showViewport(to)}`, note };
  const oneSided = !from.viewport !== !to.viewport;
  if (oneSided && bound !== "none" && typeof from.value === "number" && typeof to.value === "number") {
    const looser = bound === "max" ? to.value > from.value : to.value < from.value;
    if (looser) return { kind: "LOOSENED", ...moved };
  }
  return { kind: "MOVED", ...moved };
}

const showViewport = (e: ThresholdEntry): string => (e.viewport ? `${e.viewport.width}x${e.viewport.height}` : "no viewport");

/**
 * The base row a new keyed row overrides for its screen: for a role row, the
 * base's row for its register (every role), else the `*` row; for a register
 * row, the `*` row. Null when the base bounded nothing there.
 */
function overriddenRow(base: readonly ThresholdEntry[], n: ThresholdEntry): ThresholdEntry | null {
  const same = (e: ThresholdEntry, register: string, role: string): boolean =>
    e.family === n.family && e.measure === n.measure && (e.register ?? "*") === register && (e.role ?? "*") === role && e.value !== null && e.value !== undefined;
  const chain: [string, string][] = [];
  if ((n.role ?? "*") !== "*") chain.push([n.register ?? "*", "*"]);
  if ((n.register ?? "*") !== "*") chain.push(["*", "*"]);
  for (const [register, role] of chain) {
    const hit = base.find((e) => same(e, register, role));
    if (hit) return hit;
  }
  return null;
}

export function formatMove(m: Move): string {
  return `${m.kind} ${m.check} ${m.from} -> ${m.to}${m.note ? ` (${m.note})` : ""}`;
}

export function stepSummary(base: string, moves: Move[], unreadable = 0): string {
  const loosened = moves.filter((m) => m.kind === "LOOSENED");
  const lines = [`### design-kit: bounds changed against \`${base}\``, ""];
  if (unreadable > 0) lines.push(`${unreadable} of 2 files could not be read at the base: not compared (UNKNOWN, not a clean diff).`);
  if (moves.length === 0 && unreadable === 0) lines.push("No budget or threshold loosened.");
  else lines.push(...moves.map((m) => `- \`${formatMove(m)}\``));
  lines.push("", `${loosened.length} loosened. A loosened check returns to \`draft\` (its \`check_version\` changed). Marked, not failed.`, "");
  return lines.join("\n");
}

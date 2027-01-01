import * as React from "react";
import { Button } from "./button.js";
import { defineComponent } from "./define.js";
import { statesRule, t, type ComponentStyles, type Rule } from "./style.js";

export const appShellDef = defineComponent({
  name: "AppShell",
  props: { variant: ["sidebar", "topbar"] },
  states: ["default"],
});

/** One navigation entry. Denied (`can(requires)` false): hidden, or with `whenDenied: "disable"` shown disabled with its `reason`. */
export type AppShellEntry = { id: string; label: string; href: string; requires?: string } & (
  | { whenDenied?: "hide"; reason?: never }
  | { whenDenied: "disable"; reason: string }
);

/** A group of entries. A denied `requires` hides it; one with no entry left is not rendered. */
export interface AppShellSection {
  id: string;
  label: string;
  requires?: string;
  entries: readonly AppShellEntry[];
}

/** A link in the account menu (the app's profile page, sign-out). */
export interface AppShellLink {
  id: string;
  label: string;
  href: string;
}

/** Who is acting. The role always shows in the control; the name where the width allows, else in its menu. */
export interface AppShellAccount {
  name?: string;
  role: string;
  items?: readonly AppShellLink[];
}

export interface AppShellCart {
  label: string;
  href: string;
  count?: number;
}

export interface AppShellProps {
  variant?: "sidebar" | "topbar";
  product: string;
  sections: readonly AppShellSection[];
  can: (permission: string) => boolean;
  current?: string;
  account?: AppShellAccount;
  cart?: AppShellCart;
  menuLabel?: string;
  /** DOM id prefix: `<id>-menu`, `-nav`, `-account`, `-cart`, `-entry-<id>`, `-item-<id>`, `-section-<id>`. */
  id?: string;
  children?: React.ReactNode;
}

/** The toggle button in a wrapper, or null when the current width does not lay it out (display: none). */
function toggleOf(wrapper: HTMLElement | null): HTMLButtonElement | null {
  const b = wrapper?.querySelector<HTMLButtonElement>(":scope > .dk-button") ?? null;
  return b !== null && b.getClientRects().length > 0 ? b : null;
}

/**
 * The app shell: navigation grouped by permission, the acting account and role, and an optional cart, one step from any scroll position (under the `short` height the bar scrolls away, except the wide sidebar).
 * @use The default shell of a product; derive its entries from every role's tasks. A declared design replaces it.
 * @avoid A product whose declared design has its own shell.
 */
export function AppShell(props: AppShellProps): React.ReactElement {
  const { variant = "sidebar", product, sections, can, current, account, cart, menuLabel = "Menu", children } = props;
  const generated = React.useId();
  const base = props.id ?? `dk-shell-${generated}`;
  const [open, setOpen] = React.useState(false);
  const [accountOpen, setAccountOpen] = React.useState(false);
  // One namespace per kind, so an entry, an item and a section never share an id, nor take a control's.
  const navId = `${base}-nav`;
  const accountMenuId = `${base}-account-menu`;
  const entryId = (id: string): string => `${base}-entry-${id}`;
  const itemId = (id: string): string => `${base}-item-${id}`;
  const sectionLabelId = (id: string): string => `${base}-section-${id}`;
  // The wrappers of the two toggles, held as state through callback refs, so a wrapper mounted after the
  // first render (an account passed later) is observed too. Their buttons are Button elements, which take
  // no ref of their own.
  const [menuEl, setMenuEl] = React.useState<HTMLSpanElement | null>(null);
  const [accountEl, setAccountEl] = React.useState<HTMLSpanElement | null>(null);
  // An open state left from another width must not survive its toggle: when a toggle stops being laid out
  // (the menu control at the wide form, a name-only account's toggle there), its menu closes.
  React.useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const watch = (wrapper: HTMLSpanElement | null, close: () => void): ResizeObserver | null => {
      if (wrapper === null) return null;
      const ro = new ResizeObserver(() => {
        if (toggleOf(wrapper) === null) close();
      });
      ro.observe(wrapper);
      // A toggle's own box changes too (display: none on the button alone leaves the wrapper's).
      const button = wrapper.querySelector(":scope > .dk-button");
      if (button) ro.observe(button);
      return ro;
    };
    const observers = [watch(menuEl, () => setOpen(false)), watch(accountEl, () => setAccountOpen(false))];
    return () => observers.forEach((o) => o?.disconnect());
  }, [menuEl, accountEl]);
  // On the bar and the nav only, never the page: an Escape in <main> (a search field, a Dialog) is not the
  // shell's. It closes the menu that holds the key's target, and focus returns to that menu's own toggle.
  const closeOnEscape = (ev: React.KeyboardEvent): void => {
    if (ev.key !== "Escape" || ev.defaultPrevented) return;
    const target = ev.target instanceof Node ? ev.target : null;
    const inAccount = accountOpen && target !== null && accountEl !== null && accountEl.contains(target);
    if (inAccount || (accountOpen && !open)) {
      setAccountOpen(false);
      toggleOf(accountEl)?.focus();
    } else if (open) {
      setOpen(false);
      toggleOf(menuEl)?.focus();
    }
  };

  const shown = sections
    .filter((s) => s.requires === undefined || can(s.requires))
    .map((s) => ({ ...s, entries: s.entries.filter((e) => e.requires === undefined || can(e.requires) || e.whenDenied === "disable") }))
    .filter((s) => s.entries.length > 0);

  const entry = (e: AppShellEntry): React.ReactElement => {
    const id = entryId(e.id);
    if (e.requires !== undefined && !can(e.requires)) {
      // Only `whenDenied: "disable"` reaches here: shown, not usable, and saying why.
      return (
        <a id={id} className="dk-app-shell-entry" role="link" aria-disabled="true" tabIndex={0}>
          {e.label}
          <span className="dk-app-shell-reason">{e.reason}</span>
        </a>
      );
    }
    return (
      <a id={id} className="dk-app-shell-entry" href={e.href} aria-current={e.id === current ? "page" : undefined} onClick={() => setOpen(false)}>
        {e.label}
      </a>
    );
  };

  // What the account menu holds at each width: `always` (items), `narrow` (a name only, which the wide
  // form shows in the control, so there the toggle gives way to a static label) or `none` (a role only).
  const hasItems = (account?.items?.length ?? 0) > 0;
  const menu = account === undefined ? "none" : hasItems ? "always" : account.name !== undefined ? "narrow" : "none";
  const name = account?.name === undefined ? null : <span className="dk-app-shell-account-name">{account.name}</span>;
  return (
    <div className="dk-app-shell" data-variant={variant} data-open={open ? "true" : "false"}>
      <div className="dk-app-shell-top" onKeyDown={closeOnEscape}>
        <div className="dk-app-shell-bar">
          <span className="dk-app-shell-product">{product}</span>
          <span className="dk-app-shell-tools">
            {account === undefined ? null : (
              <span ref={setAccountEl} className="dk-app-shell-account" data-menu={menu}>
                {menu === "none" ? null : (
                  <Button id={`${base}-account`} variant="quiet" aria-expanded={accountOpen} aria-controls={accountMenuId} onClick={() => setAccountOpen((o) => !o)}>
                    <span className="dk-app-shell-role">{account.role}</span>
                    {name}
                  </Button>
                )}
                {menu === "always" ? null : (
                  <span id={menu === "none" ? `${base}-account` : undefined} className="dk-app-shell-role dk-app-shell-account-static">
                    {account.role}
                    {name}
                  </span>
                )}
                {menu === "none" ? null : (
                  <span id={accountMenuId} className="dk-app-shell-account-menu" hidden={!accountOpen}>
                    {account.name === undefined ? null : <span className="dk-app-shell-account-menu-name">{account.name}</span>}
                    {(account.items ?? []).map((i) => (
                      <a key={i.id} id={itemId(i.id)} className="dk-app-shell-entry" href={i.href} onClick={() => setAccountOpen(false)}>
                        {i.label}
                      </a>
                    ))}
                  </span>
                )}
              </span>
            )}
            {cart === undefined ? null : (
              <a id={`${base}-cart`} className="dk-app-shell-cart" href={cart.href}>
                {cart.label}
                {cart.count === undefined ? null : <span className="dk-app-shell-count">{cart.count}</span>}
              </a>
            )}
          </span>
          <span ref={setMenuEl} className="dk-app-shell-menu">
            <Button id={`${base}-menu`} variant="quiet" aria-expanded={open} aria-controls={navId} onClick={() => setOpen((o) => !o)}>
              {menuLabel}
            </Button>
          </span>
        </div>
        <nav id={navId} className="dk-app-shell-nav" aria-label={menuLabel}>
          {shown.map((s) => (
            <div key={s.id} className="dk-app-shell-section" role="group" aria-labelledby={sectionLabelId(s.id)}>
              <span id={sectionLabelId(s.id)} className="dk-app-shell-section-label">
                {s.label}
              </span>
              {s.entries.map((e) => (
                <React.Fragment key={e.id}>{entry(e)}</React.Fragment>
              ))}
            </div>
          ))}
        </nav>
      </div>
      <main className="dk-app-shell-main">{children}</main>
    </div>
  );
}

const BAR = t("layout-shell-bar");
const SIDEBAR = '.dk-app-shell[data-variant="sidebar"]';
const TOPBAR = '.dk-app-shell[data-variant="topbar"]';
const control = { "box-sizing": "border-box", height: BAR, display: "inline-flex", "align-items": "center", gap: t("space-scale-2") };

/**
 * Narrow (the default): a fixed bar of one control's height; the entries sit in
 * a menu panel. `wide`: the sidebar (sticky, beside the content, scrolling
 * within itself) or the top bar with the entries inline. `short`: the bar
 * unpins. Scroll padding equals the pinned height (WCAG 2.4.11). The literals
 * left are structure, not skin: the viewport bound 100dvh (alone, or less the
 * bar in the open panel's calc; plan D5), the account menu's `top: 100%` (it
 * opens below its control), and unitless zeros, grid lines and flex factors.
 */
const rules: Rule[] = [
  statesRule(".dk-app-shell", appShellDef),
  {
    selector: ".dk-app-shell",
    decls: { "padding-top": BAR, "font-family": t("type-family-sans"), "font-size": t("type-scale-md"), color: t("color-role-text"), "background-color": t("color-role-surface") },
  },
  { selector: "html:has(.dk-app-shell)", decls: { "scroll-padding-top": BAR } },
  { selector: "body:has(.dk-app-shell)", decls: { margin: "0" } },
  {
    selector: ".dk-app-shell-top",
    decls: { position: "fixed", top: "0", left: "0", right: "0", "z-index": "1", "background-color": t("color-role-surface"), "box-shadow": `0 ${t("space-border-width")} 0 ${t("color-role-border")}` },
  },
  { selector: ".dk-app-shell-bar", decls: { display: "flex", "align-items": "stretch", gap: t("space-scale-2"), "box-sizing": "border-box", height: BAR, "padding-left": t("space-scale-3") } },
  { selector: ".dk-app-shell-product", decls: { flex: "1 1 auto", "min-width": "0", "align-self": "center", overflow: "hidden", "white-space": "nowrap", "text-overflow": "ellipsis", "font-weight": t("type-weight-strong") } },
  { selector: ".dk-app-shell-tools, .dk-app-shell-menu, .dk-app-shell-account", decls: { display: "flex", "align-items": "stretch", gap: t("space-scale-2") } },
  { selector: ".dk-app-shell-account", decls: { position: "relative" } },
  { selector: ".dk-app-shell-bar .dk-button, .dk-app-shell-cart, .dk-app-shell-account > .dk-app-shell-role", decls: { ...control, margin: "0", "border-radius": "0" } },
  { selector: ".dk-app-shell-cart", decls: { padding: `0 ${t("space-scale-3")}`, color: t("color-role-text"), "text-decoration": "none" } },
  { selector: ".dk-app-shell-count", decls: { "font-weight": t("type-weight-strong"), color: t("color-role-accent") } },
  { selector: ".dk-app-shell-account-name", decls: { display: "none" } },
  // A name-only account: a toggle at the narrow form (the name is in its menu), a static label at the wide form.
  { selector: '.dk-app-shell-account[data-menu="narrow"] > .dk-app-shell-account-static', decls: { display: "none" } },
  {
    selector: ".dk-app-shell-account-menu",
    decls: { position: "absolute", right: "0", top: "100%", "z-index": "1", display: "flex", "flex-direction": "column", "background-color": t("color-role-surface"), border: `${t("space-border-width")} solid ${t("color-role-border")}` },
  },
  { selector: ".dk-app-shell-account-menu[hidden]", decls: { display: "none" } },
  { selector: ".dk-app-shell-account-menu-name", decls: { padding: t("space-scale-2"), color: t("color-role-muted") } },
  { selector: ".dk-app-shell-nav", decls: { display: "none" } },
  { selector: '.dk-app-shell[data-open="true"] .dk-app-shell-nav', decls: { display: "block", "max-height": `calc(100dvh - ${BAR})`, "overflow-y": "auto" } },
  { selector: ".dk-app-shell-section-label", decls: { display: "block", padding: `${t("space-scale-2")} ${t("space-scale-3")}`, color: t("color-role-muted"), "font-size": t("type-scale-sm") } },
  {
    selector: ".dk-app-shell-entry",
    decls: { display: "block", "box-sizing": "border-box", "min-height": BAR, padding: `${t("space-scale-2")} ${t("space-scale-3")}`, color: t("color-role-text"), "text-decoration": "none" },
  },
  { selector: '.dk-app-shell-entry[aria-current="page"]', decls: { "font-weight": t("type-weight-strong"), "background-color": t("color-role-surface-hover") } },
  { selector: '.dk-app-shell-entry[aria-disabled="true"]', decls: { color: t("color-role-muted"), cursor: "not-allowed" } },
  { selector: ".dk-app-shell-entry:focus-visible", decls: { outline: `${t("space-focus-width")} solid ${t("color-role-accent")}`, "outline-offset": `calc(-1 * ${t("space-focus-width")})` } },
  { selector: ".dk-app-shell-reason", decls: { display: "block", "font-size": t("type-scale-sm") } },
  { selector: ".dk-app-shell-main", decls: { "min-width": "0" } },

  // wide, sidebar: beside the content, in view while it scrolls, scrolling within itself when taller than the viewport.
  { when: "wide", selector: SIDEBAR, decls: { display: "grid", "grid-template-columns": `${t("layout-shell-sidebar")} minmax(0, 1fr)`, "align-items": "start", "padding-top": "0" } },
  { when: "wide", selector: `html:has(${SIDEBAR})`, decls: { "scroll-padding-top": "0" } },
  {
    when: "wide",
    selector: `${SIDEBAR} > .dk-app-shell-top`,
    decls: { position: "sticky", "max-height": "100dvh", "overflow-y": "auto", "box-shadow": `${t("space-border-width")} 0 0 ${t("color-role-border")}` },
  },
  { when: "wide", selector: `${SIDEBAR} .dk-app-shell-bar`, decls: { "flex-wrap": "wrap", height: "auto", "min-height": BAR } },
  { when: "wide", selector: ".dk-app-shell-menu", decls: { display: "none" } },
  { when: "wide", selector: ".dk-app-shell-nav", decls: { display: "block" } },
  { when: "wide", selector: ".dk-app-shell-account-name", decls: { display: "inline" } },
  { when: "wide", selector: ".dk-app-shell-account-menu-name", decls: { display: "none" } },
  { when: "wide", selector: '.dk-app-shell-account[data-menu="narrow"] > .dk-button', decls: { display: "none" } },
  { when: "wide", selector: '.dk-app-shell-account[data-menu="narrow"] > .dk-app-shell-account-static', decls: { display: "inline-flex" } },
  { when: "wide", selector: '.dk-app-shell-account[data-menu="narrow"] > .dk-app-shell-account-menu', decls: { display: "none" } },
  // wide, top bar: one row of one control's height, the entries inline between the product and the tools.
  { when: "wide", selector: `${TOPBAR} > .dk-app-shell-top`, decls: { display: "grid", "grid-template-columns": "auto minmax(0, 1fr) auto", height: BAR } },
  { when: "wide", selector: `${TOPBAR} .dk-app-shell-bar`, decls: { display: "contents" } },
  { when: "wide", selector: `${TOPBAR} .dk-app-shell-product`, decls: { "grid-column": "1", "grid-row": "1" } },
  { when: "wide", selector: `${TOPBAR} .dk-app-shell-nav`, decls: { display: "flex", "grid-column": "2", "grid-row": "1", "overflow-x": "auto" } },
  { when: "wide", selector: `${TOPBAR} .dk-app-shell-tools`, decls: { "grid-column": "3", "grid-row": "1" } },
  { when: "wide", selector: `${TOPBAR} .dk-app-shell-section`, decls: { display: "flex", "align-items": "center", "white-space": "nowrap" } },
  { when: "wide", selector: `${TOPBAR} .dk-app-shell-entry`, decls: { display: "flex", "flex-direction": "column", "justify-content": "center", height: BAR, "min-height": "0", "padding-top": "0", "padding-bottom": "0" } },

  // short: the pinned bar would take more than its budget, so it unpins (the sidebar's higher specificity keeps it in view).
  { when: "short", selector: ".dk-app-shell", decls: { "padding-top": "0" } },
  { when: "short", selector: "html:has(.dk-app-shell)", decls: { "scroll-padding-top": "0" } },
  { when: "short", selector: ".dk-app-shell-top", decls: { position: "static" } },
  { when: "short", selector: '.dk-app-shell[data-open="true"] .dk-app-shell-nav', decls: { "max-height": "none" } },
];

// The root is a generic container (a <div> holding the nav and <main>), like DataTable's.
export const appShellStyles: ComponentStyles = { elementType: "generic", rules };

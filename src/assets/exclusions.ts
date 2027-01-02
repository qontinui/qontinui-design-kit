/**
 * Which entry of `excluded` leaves a file out, in one place, so `check` and
 * `compile` agree.
 *
 * A `published_page` leaves out a folder, not whatever its glob reaches: the
 * folder needs an `index.html` that the glob matches too, and it is never the
 * app root or a folder that holds the media root, because those are the app
 * itself. So `public/<name>/` in place of `public/media/` does not hide the
 * app's own pictures. It wins over the other reasons, because `compile` counts
 * those, and a page that it counted would be drift at every publish.
 */
import path from "node:path";
import { globToRegExp } from "./glob.js";
import { nestedOwner, nestedRootsIn } from "./scan.js";
import type { Exclusion } from "./types.js";

export interface LeftOut extends Exclusion {
  /** The folder of the published page the file is in; null for every other reason. */
  page: string | null;
}

/** `files` are the app's files, media or not, by path: they say which folders are pages. */
export function exclusionsOf(excluded: readonly Exclusion[], files: readonly string[], mediaRoot: string): (p: string) => LeftOut | null {
  const globs = excluded.map((e) => ({ ...e, re: globToRegExp(e.glob) }));
  const others = globs.filter((e) => e.reason !== "published_page");
  const folders = files.filter((f) => f.endsWith("/index.html")).filter((f) => !mediaRoot.startsWith(path.posix.dirname(f) + "/"));
  const pages = globs
    .filter((e) => e.reason === "published_page")
    .map((e) => ({ ...e, folders: folders.filter((f) => e.re.test(f)).map((f) => path.posix.dirname(f)).sort() }));
  return (p) => {
    for (const e of p.startsWith(mediaRoot + "/") ? [] : pages) {
      // Sorted, so the page itself comes before a folder inside it that has an index.html too.
      const page = e.re.test(p) ? e.folders.find((d) => p.startsWith(d + "/")) : undefined;
      if (page !== undefined) return { glob: e.glob, reason: e.reason, page };
    }
    const e = others.find((x) => x.re.test(p));
    return e ? { glob: e.glob, reason: e.reason, page: null } : null;
  };
}

/**
 * Was a file of the base part of a published page there? The base's own
 * manifest answers, because today's may have dropped the page. `text` is that
 * manifest, null when there was none; the answer is null when it is not JSON.
 * It was checked when it landed, so it is read leniently here: a part with
 * another shape leaves nothing out. An app inside the app answers for itself.
 */
export function pagesOfBase(text: string | null, files: readonly string[], { mediaRoot, sources }: { mediaRoot: string; sources: string }): ((p: string) => boolean) | null {
  let doc: Record<string, unknown>;
  try {
    doc = Object(JSON.parse(text ?? "{}")) as Record<string, unknown>;
  } catch {
    return null;
  }
  const entries = (list: string): Record<string, unknown>[] => (Array.isArray(doc[list]) ? (doc[list] as unknown[]) : []).map((x) => Object(x) as Record<string, unknown>);
  // Trimmed, as the parser does.
  const strings = (from: Record<string, unknown>[], key: string): string[] => from.map((x) => x[key]).filter((v) => typeof v === "string").map((v) => v.trim());
  const nested = nestedRootsIn(files, sources);
  const own = (p: string): boolean => nestedOwner(p, nested) === null;
  const globs = strings(entries("excluded").filter((e) => e["reason"] === "published_page"), "glob");
  const leftOut = exclusionsOf(globs.map((glob) => ({ glob, reason: "published_page" })), files, mediaRoot);
  const declared = new Set([...strings(entries("files"), "path"), ...strings(entries("framework_placed"), "path")]);
  const managed = strings(entries("managed_elsewhere"), "directory");
  return (p) => own(p) && leftOut(p) !== null && !declared.has(p) && !managed.some((d) => p.startsWith(d + "/"));
}

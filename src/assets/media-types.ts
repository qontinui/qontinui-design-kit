/**
 * The closed list of file types that are media (plan
 * `2027-01-01-every-ui-project-keeps-style-and-media-in-one-layout-and-the-overview-shows-it`
 * D2). Nothing else is. design-kit, coord and the Overview page use this one
 * list; the package publishes it as `schema/media-types.json`.
 */

/** The five folders of a media root, and of `design/sources/`. */
export const CATEGORIES = ["brand", "icons", "images", "video", "fonts"] as const;
export type Category = (typeof CATEGORIES)[number];

export const MEDIA_TYPES = ["picture", "icon_container", "video", "animation", "font"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

export interface MediaTypeRow {
  type: MediaType;
  /** The type in plain words, for a message. */
  label: string;
  /** Extension (lowercase, no dot) to content type. */
  extensions: Readonly<Record<string, string>>;
  /** How the type is recognised from the bytes. */
  recognised_by: string;
  /** The categories a file of this type may have. */
  categories: readonly Category[];
  /** Set when an extension is media only inside a folder of this category (a Lottie animation is a `.json`). */
  only_inside: Category | null;
}

export const MEDIA_TYPE_TABLE: readonly MediaTypeRow[] = [
  {
    type: "picture",
    label: "picture",
    extensions: {
      png: "image/png",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      webp: "image/webp",
      avif: "image/avif",
      gif: "image/gif",
      svg: "image/svg+xml",
    },
    recognised_by: "file signature; for SVG the root element",
    categories: ["brand", "icons", "images"],
    only_inside: null,
  },
  {
    type: "icon_container",
    label: "icon container",
    extensions: { ico: "image/x-icon", icns: "image/icns" },
    recognised_by: "file signature",
    categories: ["brand", "icons"],
    only_inside: null,
  },
  {
    type: "video",
    label: "video",
    extensions: { mp4: "video/mp4", webm: "video/webm" },
    recognised_by: "file signature",
    categories: ["video"],
    only_inside: null,
  },
  {
    type: "animation",
    label: "animation (Lottie)",
    extensions: { json: "application/json" },
    recognised_by: "a JSON object with `v` and `layers`",
    categories: ["video"],
    only_inside: "video",
  },
  {
    type: "font",
    label: "font",
    extensions: { woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf" },
    recognised_by: "file signature",
    categories: ["fonts"],
    only_inside: null,
  },
];

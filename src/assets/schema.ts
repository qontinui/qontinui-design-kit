/**
 * The two JSON files the package publishes beside its code, for readers that
 * are not TypeScript: the JSON Schema of `design/assets.json` and the media
 * type table. Both are built from the same lists the parser uses;
 * `npm run schemas` writes them into `schema/`, and a test fails when a
 * committed one differs.
 *
 * The schema states what JSON Schema can: the shape, the words and the
 * patterns. `design-kit assets check` is the authority; it also refuses a
 * duplicate path, a licence that is no SPDX id, a category its type does not
 * allow, and a logo that is not declared.
 */
import { CATEGORIES, MEDIA_TYPE_TABLE } from "./media-types.js";
import { ASSETS_SCHEMA_VERSION, EXCLUDE_REASONS, FONT_PROVIDERS, FRAMEWORKS, LIBRARY_KINDS, MANAGED_FORMATS, ORIGINS } from "./types.js";

type Json = Record<string, unknown>;

const text = (description: string): Json => ({ type: "string", pattern: "\\S", description });
const word = (values: readonly string[], description: string): Json => ({ enum: [...values], description });
/** `^\$` keys are comments and `$schema`; anything else unknown is refused. */
const object = (required: readonly string[], properties: Json, more: Json = {}): Json => ({
  type: "object",
  required: [...required],
  properties,
  patternProperties: { "^\\$": {} },
  additionalProperties: false,
  ...more,
});

const PATH = {
  type: "string",
  pattern: "^(?![A-Za-z]:)(?!.*(?:^|/)\\.{1,2}(?:/|$))[^/\\\\]+(?:/[^/\\\\]+)*$",
  description: "A path relative to the app root, with / between its parts. It never leaves the app root.",
};
const RIGHTS: Json = {
  origin: word(ORIGINS, "Where it comes from."),
  licence: text("own, commercial (with a licence_note), unknown, or an SPDX id such as OFL-1.1."),
  licence_note: text("The terms in plain words. Required with commercial."),
  ai_generated: { type: ["boolean", "null"], description: "Did AI make it? null when it is not known." },
};
const COMMERCIAL: Json = { if: { properties: { licence: { const: "commercial" } }, required: ["licence"] }, then: { required: ["licence_note"] } };

const extensionPattern = (type: string): string => {
  const row = MEDIA_TYPE_TABLE.find((r) => r.type === type);
  const chars = (e: string): string => [...e].map((c) => (/[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c)).join("");
  return `\\.(?:${Object.keys(row?.extensions ?? {}).map(chars).join("|")})$`;
};

function fileEntry(placed: boolean): Json {
  return object(
    ["path", "category", "title", "used_for", "sha256", "bytes", "origin", "licence", "ai_generated", ...(placed ? ["required_by"] : [])],
    {
      path: PATH,
      category: word(CATEGORIES, "The folder of the media root the file belongs to."),
      role: text("What the file is to the product, for example logo."),
      title: text("A short name a person reads."),
      family: text("A font's family name as the stylesheet spells it, or unknown. Required on a font, refused on anything else."),
      used_for: text("One plain sentence, or unknown."),
      alt: text("What a person who cannot see it needs to know, or unknown."),
      decorative: { const: true, description: "The file says nothing a reader needs." },
      ...(placed ? { required_by: text("What requires the file at this path, in one sentence.") } : {}),
      sha256: { type: "string", pattern: "^[0-9a-f]{64}$", description: "Filled by `design-kit assets sync`." },
      bytes: { type: "integer", minimum: 0, description: "Filled by `design-kit assets sync`." },
      ...RIGHTS,
      licence_file: { ...PATH, description: "The licence text that travels with the file." },
      source: text("Where it came from: a URL, or the original in design/sources/."),
    },
    {
      allOf: [
        COMMERCIAL,
        {
          if: { properties: { path: { pattern: extensionPattern("font") } }, required: ["path"] },
          then: { required: ["family"], not: { anyOf: [{ required: ["alt"] }, { required: ["decorative"] }] } },
          else: { oneOf: [{ required: ["alt"] }, { required: ["decorative"] }], not: { required: ["family"] } },
        },
      ],
    },
  );
}

/** The JSON Schema (draft-07) of `design/assets.json`. */
export function assetsSchema(): Json {
  const version = { const: ASSETS_SCHEMA_VERSION };
  const list = (items: Json, description: string): Json => ({ type: "array", items, description });
  const app = object(["schema_version", "title", "framework", "identity"], {
    schema_version: version,
    title: text("The product's name as a person reads it, or unknown."),
    framework: word(FRAMEWORKS, "The kind of app; it decides where the media root is."),
    identity: {
      description: "The product's logo: a declared path, with a state when nobody decided it; undecided with what stands in; or none with the reason.",
      oneOf: [
        object(["logo"], { logo: { allOf: [PATH, { not: { enum: ["undecided", "none"] } }] } }),
        object(["logo", "state"], {
          logo: { allOf: [PATH, { not: { enum: ["undecided", "none"] } }, { not: { pattern: "^design/sources/" } }] },
          state: { const: "in_use", description: "The logo ships, and nobody decided it. Leave it out of a decided logo." },
        }),
        object(["logo", "stands_in"], { logo: { const: "undecided" }, stands_in: text("What shows instead, for example: The name as text.") }),
        object(["logo", "reason"], { logo: { const: "none" }, reason: text("Why the product has no logo.") }),
      ],
    },
    files: list(fileEntry(false), "The files in the media root, and the originals in design/sources/."),
    framework_placed: list(fileEntry(true), "The files a framework requires at a fixed path."),
    managed_elsewhere: list(
      object(["directory", "manifest", "format"], { directory: PATH, manifest: PATH, format: word(MANAGED_FORMATS, "Who writes the other manifest.") }),
      "The directories another manifest owns.",
    ),
    libraries: list(
      object(
        ["kind", "name", "used_for", "origin", "licence", "ai_generated"],
        { kind: word(LIBRARY_KINDS, "An icon library or a hosted font."), name: text("The library's name."), used_for: text("One plain sentence, or unknown."), ...RIGHTS, family: text("The font's family name."), provider: word(FONT_PROVIDERS, "Who hosts the font. Leave it out when it is none of these.") },
        { allOf: [COMMERCIAL, { if: { properties: { kind: { const: "font" } }, required: ["kind"] }, then: { required: ["family"] }, else: { not: { anyOf: [{ required: ["family"] }, { required: ["provider"] }] } } }] },
      ),
      "What ships without a file.",
    ),
    excluded: list(
      object(["glob", "reason"], { glob: { ...PATH, description: "* inside one part, ** across parts, ? one character." }, reason: word(EXCLUDE_REASONS, "Why these files are not part of the look.") }),
      "The tracked media files that are not part of the app's look.",
    ),
  });
  const noApps = object(["schema_version", "apps", "reason"], { schema_version: version, apps: { const: "none" }, reason: text("Why this repo has no app.") });
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    $id: "https://raw.githubusercontent.com/qontinui/qontinui-design-kit/main/schema/assets.schema.json",
    title: "design/assets.json",
    description: "What each media file of an app is, who made it, and whether it may be used. Read by @qontinui/design-kit.",
    if: { required: ["apps"] },
    then: noApps,
    else: app,
  };
}

/** The media type table as JSON: the closed list design-kit, coord and the Overview share. */
export const mediaTypesJson = (): Json => ({ schema_version: 1, categories: [...CATEGORIES], types: MEDIA_TYPE_TABLE });

/** File name in `schema/` to content. */
export const schemaFiles = (): Record<string, string> => ({
  "assets.schema.json": JSON.stringify(assetsSchema(), null, 2) + "\n",
  "media-types.json": JSON.stringify(mediaTypesJson(), null, 2) + "\n",
});

# qontinui-design-kit

Design-language compiler, exclusive Tailwind v4 theme, state-complete component kit and specimen for Qontinui-built products. MIT.

Status: Phases 1 to 6 of plan `2026-11-19-the-visual-system-is-prose-no-build-step-compiles-and-the-project-template-ships-no-design` (the repo, three probes, the compiler core, the token-package adapter, the rule-bearing guide with budgets and thresholds, the state-complete kit slice with its specimen and state check, and the generated component index). The template wiring is a later phase.

## Use

Install the kit in its own folder below the app. Ignore that folder's `node_modules` in git: a rule `/node_modules` does not cover it.

```sh
# in the app root, the directory that holds design/
npm install --prefix design/kit github:qontinui/qontinui-design-kit#<tag>   # prepare builds dist/; commit package.json and package-lock.json
printf '\ndesign/kit/node_modules/\n' >> .gitignore
dk=design/kit/node_modules/.bin/design-kit
"$dk" compile            # design/language.dtcg.json -> src/design/{tokens.css,tokens.ts,theme.css,compile-report.json} and design/compiled.json
"$dk" compile --check    # exit 1 when the committed outputs differ from a fresh compile
"$dk" status             # each group's state and the next undeclared group
"$dk" diff --base origin/main      # LOOSENED lines for budgets and thresholds that moved toward permissive; exit 0 always
"$dk" lint-classes src             # arbitrary-value classes and inline literal colours or lengths in .tsx files
"$dk" specimen [--check]           # specimen.html: every component x variant x state, plus a design-system board
"$dk" check-states specimen.html   # forced-state measurement through the published exec door -> state-coverage.json
"$dk" validate-guide src/design/<app>.styleguide.uibridge.json specimen.html
"$dk" validate-guide <guide> http://localhost:3001/route --storage-state auth.json --json out/route.json   # an authed route, machine-readable
"$dk" index [--check]              # the component index between the markers in CLAUDE.md
"$dk" assets init                  # write the first design/assets.json from the files git tracks
"$dk" assets sync                  # fill the sha256 and bytes of every declared file
"$dk" assets check [--base origin/main]   # does design/assets.json agree with the files git tracks?
```

`compile` needs the source, `design/language.dtcg.json`; "The source" below says what it holds. `index`, `check-states` and `validate-guide` need optional peers: `typescript` for `index`, and for the other two the packages that "The kit slice, the specimen and the state check" names. An app that imports the kit's components also installs the kit in its own `package.json`, because its code cannot see a package in `design/kit/`.

Call the installed file, as above. A bare `npx design-kit` finds only a kit that is installed in the app's folder, in one above it, or globally. Otherwise npx asks the public npm registry for a package of that name, and this kit is not published there.

Exit codes: 0 ok, 1 drift (`--check`) or findings, 2 the source was refused or the command was misused, 3 UNKNOWN (the instrument could not measure, or the list of files, a tracked file or the `--base` ref could not be read). A `validate-guide --json` report that cannot be written exits 2 after the verdict is printed.

## The source: `design/language.dtcg.json`

A DTCG 2025.10 document. Every leaf carries `$extensions.qontinui.source`, one of:

| source | meaning |
|---|---|
| `declared` | the owner or the tenant's visual system states it |
| `resolved(<package>@<ref>)` | read from an imported token package; only an import produces it, a source file cannot state it |
| `authored(<notification_ref>)` | structural only (a spacing scale, a density budget, a state contract); without a ref it is listed as `unverified-provenance`, stage `draft` |
| `derived(<rule>)` | computed from a stated rule (`modular-scale`, `spacing-multiple`) with its inputs recorded |
| `in_use(<repo>@<sha>)` | the value ships today and nobody decided it; `<sha>` is the commit it was read at (7 to 40 hex digits). It goes into every output and counts as not decided |
| `undeclared` | a compile state: no value is emitted and the report says so; a default is never substituted. It may say why: `"$extensions": { "qontinui": { "source": "undeclared", "reason": "..." } }` puts the reason in the report's `undeclared` list (a `reason` on any other source is refused) |

Groups: `color`, `type`, `space`, `layout`, `motion`, `states`, `budgets`, `thresholds`, `imagery`, `exceptions`.

Identity values (every `color` leaf, `type.family.*`, `imagery.style.*`) can never be `authored`: the compiler refuses the whole source and names the policy clause `ux-priorities/style-is-resolved-from-the-tenants-declared-visual-system`. They can be `in_use`, because that states a fact and makes no choice.

Two keys beside `name` say what the values alone cannot:

```json
"$extensions": { "qontinui": {
  "name": "shop",
  "main_colours": [{ "path": "color.brand.primary", "name": "Ocean", "used_for": "Buttons and links." }],
  "without": { "code_typeface": "The product shows no code." }
} }
```

- `main_colours` is an ordered list of one to six colours. Each has the `path` of a colour leaf or role, a `name` and a `used_for`; an entry without one of them is refused. A source without the list has undecided main colours.
- `without` says that the product has no such part, and why. The parts are `main_colours`, `typeface`, `interface_colours` and `code_typeface`. It can also name one colour role: `"color.role.link": "The app has no link."`. The interface colours are then judged by the other roles. Leave a role undeclared, with a reason, when the app has the thing and nobody gave it one colour. A source that names a part or a role here and still states a value for it is refused. The report then leaves it out of `undeclared` and of `identity.state`; the state of a whole group does not change. The logo is stated in `design/assets.json` instead.

`compile-report.json` carries both, and the `in_use` leaves, when a source uses them. The style guide carries the main colours and the `in_use` leaves, under `look`. Each main colour there has the same `state` as in `design/compiled.json`. The outputs of a source that uses none of the three are unchanged.

An undeclared identity renders as a CSS **system keyword** (`Canvas`, `CanvasText`, `ButtonFace`, `GrayText`, `Highlight`, `system-ui`, ...) plus state deltas (`color-mix(in oklab, CanvasText 8%, Canvas)`). Those are the browser's values, not a palette the fleet chose. The report says `identity.state: "undeclared"` and lists the roles that fell back.

Resolve first: `"$extensions": { "qontinui": { "import": [{ "package": "@qontinui/design-tokens", "ref": "415be45", "groups": ["typeScale", "durations"] }] } }` reads the built package (at a git ref, or the installed version when `ref` is absent) and labels every leaf `resolved(@qontinui/design-tokens@<ref|version>)`. A source never copies a hex value. The web type scale needs a declared surface unit (`type.unit`, a number) because the package scale is drawn at a 1080px reference frame; with none, `type.scale` stays `undeclared`. The groups are `color`, `fontFamilies`, `typeScale`, `fontWeights` (`type.weight.*`), `lineHeights` (`type.leading.*`), `letterSpacings` (`type.tracking.*`, read only as `<number>em` and emitted in `em`), `durations`, `easings` and `reducedMotion`. A group the package does not export stays `undeclared`. Env: `DESIGN_TOKENS_REPO` (where to clone from), `DESIGN_KIT_CACHE` (where built refs are cached).

The outputs of Phase 2 are `tokens.css` (`--dk-*` custom properties), `tokens.ts` (typed `tokens` / `vars` constants), `theme.css` (a Tailwind v4 `@theme inline` block that begins `--*: initial`) and `compile-report.json`. Use `@import "tailwindcss"; @import "./design/tokens.css"; @import "./design/theme.css";`. A theme does not stop arbitrary values (`bg-[#f00]`); a later phase ships `design-kit lint-classes` for that.

Craft bands (`src/craft/arithmetic.ts`, `draft`, listed in the report as `out_of_band`, never an error): body line height 120% to 145%, measure 45 to 75 characters, interface motion 100 to 300 ms (a zero duration is a step), contrast as an OKLCH lightness difference of at least 0.40, one shadow light source.

## Where an app keeps its media, and `design/assets.json`

The unit is the **app root**: the directory that holds an app's `design/`. A repo can have several. An app root inside another one is not part of it.

```text
<app root>/
  design/
    language.dtcg.json     the style values
    assets.json            what each media file is
    compiled.json          written by `design-kit compile`
    sources/               editable originals, in the same five folders; never shipped
    kit/                   the pinned design-kit that CI installs
  <media root>/
    brand/  icons/  images/  video/  fonts/      a group folder below a category is allowed
```

| kind of app | `framework` | media root |
|---|---|---|
| Next.js | `next` | `public/media/` |
| Vite | `vite` | `public/media/` |
| Expo | `expo` | `assets/media/` |
| Docusaurus | `docusaurus` | `static/media/` |
| static site without a build | `static` | `media/` |
| browser extension | `browser-extension` | `src/media/` |
| Tauri window with plain HTML | `tauri-html` | `media/` inside the directory `build.frontendDist` names |
| render package | `render-package` | `assets/media/` |

A file is media when its extension is on this closed list, and nothing else is. The package publishes the list as `@qontinui/design-kit/schema/media-types.json`, and the manifest's JSON Schema as `@qontinui/design-kit/schema/assets.schema.json` (`npm run schemas` writes both).

| type | extensions | recognised by | folders |
|---|---|---|---|
| `picture` | `png`, `jpg`, `jpeg`, `webp`, `avif`, `gif`, `svg` | file signature; for SVG the root element | `brand/`, `icons/`, `images/` |
| `icon_container` | `ico`, `icns` | file signature | `brand/`, `icons/` |
| `video` | `mp4`, `webm` | file signature | `video/` |
| `animation` (Lottie) | `json`, only inside `video/` | an object with `v` and `layers` | `video/` |
| `font` | `woff2`, `woff`, `ttf`, `otf` | file signature | `fonts/` |

```json
{
  "schema_version": 1,
  "title": "Shop",
  "framework": "next",
  "identity": { "logo": "public/media/brand/logo.svg" },
  "files": [
    {
      "path": "public/media/brand/logo.svg",
      "category": "brand",
      "role": "logo",
      "title": "Shop logo",
      "used_for": "Shown at the top of every page.",
      "alt": "Shop",
      "sha256": "<filled by assets sync>",
      "bytes": 1234,
      "origin": "created",
      "licence": "own",
      "ai_generated": false
    }
  ],
  "framework_placed": [],
  "managed_elsewhere": [],
  "libraries": [],
  "excluded": []
}
```

- **A file** has `path`, `category`, `title`, `used_for` (one plain sentence), `alt` or `"decorative": true`, `sha256`, `bytes`, `origin` (`created`, `generated`, `licensed`, `vendored`, `unknown`), `licence` (`own`, an SPDX id, `commercial` with a `licence_note`, or `unknown`) and `ai_generated` (`true`, `false`, or `null` for not known). `role`, `source` and `licence_file` (the licence text that travels with it) are optional. A font has a `family`, as the stylesheet spells it, and neither `alt` nor `decorative`. `title`, `used_for`, `alt` and `family` may say `unknown`.
- **`identity.logo`** is required: the path of a declared file, or `"undecided"` with `stands_in` (what shows instead), or `"none"` with a `reason`. A named logo counts as decided. When it ships and nobody decided it, add `"state": "in_use"`.
- **`framework_placed`** lists files a framework requires at a fixed path, such as `src/app/favicon.ico` or `src-tauri/icons/`. Each also has `required_by`, one sentence.
- **`managed_elsewhere`** lists directories another manifest owns: `{ "directory", "manifest", "format": "qontinui-studio" }`. The kit reads that manifest and copies nothing from it.
- **`libraries`** lists what ships without a file, an icon library or a hosted font: `kind` (`icons` or `font`), `name`, `used_for`, `origin`, `licence`, `ai_generated` and, for a font, `family`. A font that is loaded from Google Fonts can also say `"provider": "google-fonts"`, the only provider the kit knows. A page that loads the same font from there can then show a sample of it.
- **`excluded`** lists globs of tracked media that is not part of the look, each with a reason: `test_fixture`, `golden_frame`, `research_output`, `documentation_screenshot` or `published_page`. An exclusion may not hide a file of the media root, because that file ships.

  `published_page` is for finished pages that another tool publishes into this repo, each with its own styles and its own record of its files, such as launch pages: `{ "glob": "public/*/**", "reason": "published_page" }`. Such a page ships, and the tool changes it without asking, so this reason has rules of its own:

  - It leaves out a folder whose `index.html` the glob matches too. Any other folder is the app's own, and its pictures need entries.
  - The app root, the media root with everything in it, and a folder that holds the media root are never such a page, whatever the glob.
  - A link in a page to a directory that holds media is a finding, as it is in the app.
  - It wins over the other reasons. An entry for a file wins over it, unless the glob of another reason matches that file too: then the manifest contradicts itself and is refused, as without a page.
  - `compiled.json` does not count these files, so a publish is no drift.
  - `assets check` names each folder in a note, with the number of files. The rights of these pictures are the other tool's to record. A picture that moves from such a page into the app is new for `--base`, and needs known rights.

- **A repo without an app** has a root `design/assets.json` that says only `{ "schema_version": 1, "apps": "none", "reason": "..." }`. This repo is one.

Inline SVG in components and `data:` URIs are code, and are outside this standard.

**`assets init`** reads the files git tracks and the app's config files. It writes `unknown` for every fact they do not show, and never overwrites a manifest. `--framework` names the kind of app when its config files do not show it (a render package has none), and `--title` the product's name.

**`assets sync`** fills `sha256` and `bytes` and changes nothing else. It exits 1 when a declared file does not exist.

The hash is of the file's bytes, and git may change the line endings of a text file at checkout (`core.autocrlf`). An SVG or a Lottie file would then fail `hash-differs` on one computer and pass on another. Add this to the repo's `.gitattributes`, unless it already sets `eol=lf` for them:

```gitattributes
*.svg -text
**/video/**/*.json -text
```

`compile --check`, `specimen --check` and `index --check` accept a file that git checked out with CRLF.

**`assets check`** prints one line per finding, `<file>: <rule>: <what is wrong and what to do>`. Lines that begin with `note:` never fail it: a shipped file whose name no tracked file mentions, the folders of pages another tool publishes, how many files still have facts that are not known, how many font files have no `family` written, each nested app and each submodule whose files were not checked, each link that leads to nothing, and each link to a directory that could not be read in full.

| rule | what is wrong |
|---|---|
| `missing-manifest` | the app has no `design/assets.json` |
| `undeclared-file` | git tracks a media file with no entry |
| `linked-directory` | a link to a directory, a link that leads to nothing, or a submodule in the media root; elsewhere, a link to a directory that holds media |
| `app-in-media-root` | a `design/` folder makes an app root in, or around, the media root |
| `outside-folder` | a file is not in the folder of its category |
| `missing-file` | a declared file does not exist, or git does not track it |
| `hash-differs`, `size-differs` | a declared file changed |
| `wrong-content` | the bytes are not what the name says, or are a Git LFS pointer |
| `symlink` | a declared file is a link |
| `missing-licence-file` | the licence text an entry names is a link, or git does not track it |
| `in-nested-app` | the file belongs to an app root inside this one |
| `excluded-but-ships` | an exclusion covers a file in the media root |
| `managed-disagrees` | the other manifest and its directory do not agree, or one of them is a link or is not tracked |
| `new-file-not-known` | with `--base`: a new file without a known `origin`, `licence` or `ai_generated` |

A manifest that cannot be read at all (a path outside the app root, an unknown category, a missing reason, a duplicate path, a missing `identity.logo`) exits 2, in `compile` and `sync` too, with one line per problem.

A tracked file that cannot be found or reached exits 3, unless it was deleted. A sparse checkout leaves files out, and an undeclared picture among them would otherwise pass. The same holds for `init`, and for `compile` when the manifest has an exclusion that it counts (every reason but `published_page`).

**In CI**, `--base <ref>` refuses a file that is new since `<ref>` while its rights are not known, so only files older than the manifest may say `unknown`. New means that neither its path nor its content was anywhere in the base's tree, so a moved file is not new and the first adoption does not fail itself. A file that the base's manifest left out as part of a published page does not count.

A new picture of a `managed_elsewhere` directory is judged by what the qontinui-studio manifest records: `ai_generated` and the reviewed terms of the image generator (`licence`). Studio writes both for every picture it publishes. It has no field for the origin of a picture that no model made, or for a picture that needs no text alternative, so `--base` never asks for those; they are in the count of facts that are not known. Terms that forbid commercial use are known, but the list of licences has no word for them: the licence reads `unknown`, and `licence_note` says what the terms are.

A base that cannot be resolved exits 3, never 0. CI checkouts are shallow, so the step fetches the base first. A pull request uses its base branch, a merge candidate uses `main`, and a push to the default branch has no base:

```yaml
- name: Install the pinned design-kit
  working-directory: <app root>
  run: npm ci --prefix design/kit
- name: Every media file is declared
  working-directory: <app root>
  env:
    PR_BASE: ${{ github.base_ref }}
  run: |
    base=""
    case "$GITHUB_EVENT_NAME:$GITHUB_REF" in
      pull_request:*) base="$PR_BASE" ;;
      push:refs/heads/merge-candidate*) base=main ;;
    esac
    if [ -n "$base" ]; then
      git fetch --no-tags --depth=1 origin "+refs/heads/$base:refs/remotes/origin/$base"
      design/kit/node_modules/.bin/design-kit assets check --base "origin/$base"
    else
      design/kit/node_modules/.bin/design-kit assets check
    fi
```

The fetch needs a login in a private repo. Where the checkout step keeps none (`persist-credentials: false`), check out with `fetch-depth: 0` instead and leave the fetch out.

Run this step only in a checkout that CI throws away. `git fetch --depth=1` cuts off the history of the clone it runs in, and a git worktree shares that clone with every other worktree. `git merge-base` with the base then answers nothing in every worktree whose branch does not contain the fetched commit. `git fetch --unshallow` repairs such a clone.

To try the step by hand, make a copy with `git clone --no-local <path>`. In the copy, run `git remote set-url origin <the real address>` first, because its `origin` is your own clone.

## `design/compiled.json`

`compile` writes it beside the source, not in the output directory, and `compile --check` fails when it is missing or stale. It holds the whole look and every media file the manifest lists, so a reader of an app needs no other file. It has no date and no kit version, and a list whose order means nothing is sorted, so the same input gives the same bytes. The TypeScript type is `CompiledStyle`.

An app without `design/assets.json` gets the file too, with `media_recorded: false`. For a repo that says `"apps": "none"`, `compile` writes no `compiled.json` and says so, and `compile --check` fails if there is one. `compile` counts excluded files with git, so a manifest with `excluded` needs a git checkout, unless `published_page` is its only reason. It counts tracked files: run `git add` first and `compile` after it, and compile again after a merge, because two branches that each add an excluded file merge cleanly and leave the count one short.

Every key is always present. A fact that does not apply or that nobody recorded is `null`; only `origin` and `licence` keep the word `unknown`.

| key | value |
|---|---|
| `schema_version` | `1` |
| `generated` | a sentence for a person who opens the file |
| `name` | the design source's own name |
| `title` | the product's name, or `null` |
| `framework` | the kind of app, or `null` |
| `media_recorded` | `false` when the app has no `design/assets.json`; then the media is not known, rather than empty |
| `look.parts` | the five parts, always in this order: `logo`, `main_colours`, `typeface`, `interface_colours`, `code_typeface` |
| `look.main_colours` | the named colours, in the source's order; empty when nobody named any |
| `look.typefaces` | every `type.family.*` leaf, by path, except those of a part the product does not have (`without`) |
| `leaves` | every leaf of the source and its imports, and every value the kit needs that the source does not state, by path |
| `media` | every media file the manifest lists, by path |
| `libraries` | what ships without a file, by name |
| `excluded` | the number of tracked media files left out, per reason; `published_page` is not in it |

A `state` is `decided`, `in_use` (it ships and nobody decided it; an `authored` leaf without a ref counts as this), `undecided` (there is no value) or `none` (the product has no such part, or nothing that the role is for). A part is as undecided as its least decided leaf, and a leaf that takes its value from another is as undecided as that one. `interface_colours` is every colour except a main colour that is not also a role.

One entry of each list:

```json
{
  "look": {
    "parts": [
      { "part": "typeface", "name": "Typeface", "state": "in_use", "values": ["Geist"], "leaves": ["type.family.sans"], "stands_in": "Geist", "reason": null }
    ],
    "main_colours": [
      { "path": "color.brand.primary", "name": "Ocean", "used_for": "Buttons and links.", "state": "decided", "value": "#336699" }
    ],
    "typefaces": [
      { "path": "type.family.sans", "part": "typeface", "state": "in_use", "family": "Geist", "value": "Geist, sans-serif", "files": [], "library": "Geist", "stands_in": null }
    ]
  },
  "leaves": [
    { "path": "color.role.link", "group": "color", "type": "color", "state": "undecided", "source": "undeclared", "value": null, "css": null, "stands_in": "LinkText", "reason": "identity role not stated or imported; renders as a platform keyword" }
  ],
  "media": [
    {
      "path": "public/media/brand/logo.svg", "placement": "media_root", "category": "brand", "type": "picture", "content_type": "image/svg+xml",
      "sha256": "<64 hex digits>", "bytes": 1234, "title": "Shop logo", "used_for": "Shown at the top of every page.", "alt": "Shop", "decorative": false,
      "origin": "created", "licence": "own", "licence_note": null, "licence_file": null, "ai_generated": false,
      "role": "logo", "source": null, "family": null, "required_by": null, "managed_by": null
    }
  ],
  "libraries": [
    { "kind": "font", "name": "Geist", "used_for": "All text.", "origin": "vendored", "licence": "OFL-1.1", "licence_note": null, "ai_generated": false, "family": "Geist", "provider": "google-fonts" }
  ],
  "excluded": [{ "reason": "test_fixture", "files": 12 }]
}
```

- `stands_in` of a part is set for `in_use` and `undecided`, and `reason` for `none`. `values` holds the logo's path, each colour's CSS, or the family names. `leaves` is empty for the logo.
- `files` of a typeface are the declared font files of that `family`, and `library` the declared library. With neither, no shipped font file and no library names the family as the stylesheet spells it. A font file whose `family` is `unknown` is matched to no typeface, and `assets check` says how many there are. `provider` of a library is `null` when the manifest does not say who hosts it.
- `value` of a leaf has every alias resolved; `css` is its CSS spelling, or `null` for a leaf that has none (a budget, a state contract). `stands_in` is the platform keyword that shows while there is no value.
- `placement` is `media_root`, `sources` (an original in `design/sources/`, which never ships), `framework_placed` or `managed_elsewhere`. `required_by` is set only for the third and `managed_by` only for the last. The list holds the files of all four.

## Guide, budgets and thresholds (Phase 4)

`compile` also writes, beside the tokens:

- `<app>.styleguide.uibridge.json`, a `StyleGuideConfig` (ui-bridge `specs/style-types.ts`) generated from the compiled tokens and the kit's own component data: a colour is a role of the palette, a radius is on the scale, a heading's size is a declared step above the body step, and each kit component declares its state matrix through the `--dk-kit-states` custom property (a hand-rolled button declares none and fails `button-state-declaration`). A rule whose group is undeclared is omitted, not invented. Token values are written in computed form where statically known (a hex colour is `rgb(r, g, b)`, a `rem` length is `px` at the 16px root, and so is an `em` font size, spacing step or radius, as in 0.1.x); an `em` tracking value or line height stays `em`, because its px depends on the element's font size. A shadow whose colour is an alias lists the resolved colour (in `tokens.css` it reads the colour's variable). `validate-guide` canonicalises every other spelling (`Canvas`, `color-mix(...)`) through the browser before it runs the published `validateElement` over the page's `getDesignSnapshot` elements. Exit 1 on any `error` rule failure. A page whose linked stylesheet did not load exits 3 `unknown(stylesheet-missing): <paths>`: a verdict over browser defaults is not a verdict on the design. "Did not load" is a `.css` 404 the kit's file server answered, or an enabled `<link rel="stylesheet">` or an `@import` whose request the page's resource timing reports at status 400 or above, or with a content type that is not `text/css` (a dev server answering a missing `.css` path with its HTML shell), or with a visible status, an empty reported content type and no rules (a sheet sent as `application/octet-stream`, same-origin or with CORS, which Chromium refuses and reports with no type; an empty sheet sent with no Content-Type reads the same way, toward UNKNOWN), or a link with no sheet despite a response, or a link with an empty `href`, or an `@import` with no sheet despite a response; a link with no `href` attribute requests nothing and is not counted. Chromium gives a 404'd or refused sheet an empty, non-null `sheet`, so the timing entry is what catches it on a URL target. A sheet is named by its decoded path on the page's own origin, and by origin and path on another, so a signed sheet URL's query stays out of the reasons and the report. A favicon, image or font 404 does not count, and a `disabled` link is skipped; a `.css` request that fails counts even when no applied sheet asked for it (a `<link rel="preload" as="style">` to a missing file): the kit's own server records it for a file target, and the page's resource timing for a `.css` a `<link>` requested on a URL target, so such a page reads UNKNOWN either way. A link or `@import` with no sheet and no response yet, or with an empty sheet and no recorded response (a 404'd sheet whose timing entry the page cleared or the buffer dropped looks exactly like it), reads `unknown(stylesheet-pending)`, and a sheet fetched from another origin without CORS (the link has no `crossorigin` attribute, its server sends no `Access-Control-Allow-Origin`, or it is a cross-origin `@import`, which the browser always fetches without CORS) reads `unknown(stylesheet-unreadable)`: both exit 3, because neither can be read as loaded. A page that loads a third-party sheet that way gets no verdict until the sheet is linked with `crossorigin` from a server that allows it; a cross-origin `@import` is never readable. The check runs before the page's elements are read and again after, so a sheet still loading at the first read is `pending` even if it loaded by the second. It sees only what resource timing records: a cross-origin sheet fetched without CORS reports status 0 and no content type, a page with more resources than the timing buffer holds (250 by default) can lose entries (for a file target the kit's own server still records a `.css` 404), the `@import`s of an unreadable sheet cannot be walked, sheets inside a shadow root are not read, a sheet for another medium (`media="print"`), an alternate sheet (`rel="alternate stylesheet"`) or a prefetched `.css` is checked like any other, and a quirks-mode page (no doctype) that applies a same-origin `text/plain` sheet still reads it as not loaded (UNKNOWN, never a pass). An `@import` naming a sheet above it (a cycle, which the browser does not follow), or one whose `supports()` condition is false (fetched, never applied, whatever its response), is not counted by the page-side check (on a file target the kit's server still records any `.css` 404, so a false-condition import of a missing file reads UNKNOWN there), and nested imports are followed to any depth. A link whose `type` is not CSS by its MIME essence (`text/css; charset=utf-8` is CSS) is never fetched and is not counted. A page the browser ended on at another origin or path than the target (a redirect: an expired `--storage-state` sent to the login page, or a trailing slash added or dropped) is `unknown(redirected)` (exit 3), naming the target and the page it ended on by origin and path; the query and fragment are neither compared nor printed in the reason (so a hash-routed app's redirect from `/#/dashboard` to `/#/login` is not seen) (a callback's code or token stays out of logs), and paths are compared decoded, so a path the browser escapes (`http://host/a|b`, requested as `/a%7Cb`) is the same page. The report's `target` field is the target as given. A file target resolves against the current directory; the guide, `--json` and `--storage-state` resolve against `--root`. `--storage-state <file>` hands the wrapper a Playwright storageState for an authed route (a file that is unreadable, or is not a JSON object with `cookies` and `origins` arrays, exits 2). `--json <file>` writes the report (`schema: 1`): `elements`, `rules`, `failures` (each with rule and element), `failuresByRule`, `unmatchedRules`, `stylesheets` (`requested`, `failed`, `unreadable`, `pending`), `instrument`, `exitCode`, and `unknown` (the `unknown(...)` reason on exit 3, else null). Fields a run that stopped before evaluating never reached are null, `failures`, `failuresByRule` and `unmatchedRules` included, so such a run never reads as "nothing failed"; `elements` is null too when the elements read were not the target's whole list (a redirect, a truncated snapshot) (an `unknown(no-rule-matched)` run did evaluate, and lists its empty results). Every `validate-guide` run with `--json`, including one refused with exit 2 at argument parsing, first removes any earlier report at that path (the command is read as the first bare word, so an argv that puts another word before `validate-guide` clears nothing, and nor does one in which `--root` or `--json` has no value or an empty one, such as an unset `"$ROOT"`, nor one spelling either `--root=<dir>` or `--json=<file>`, which is refused as an unknown option: such a run names no report it could resolve. A misspelt option such as `--rooot <dir>` cannot be told from any other unknown option, so the report is resolved against the current directory then). A `--json` path that names the guide, a file target, the `--storage-state` file or any other bare word (a word a mistyped option shifted; each resolved against `--root` and the current directory), or a directory, is refused with exit 2 and left as it is, and so is any other file that is not an earlier report (a JSON object with `schema: 1` and a numeric `exitCode`): only a report is ever removed. A path that is not a regular file (a pipe, `/dev/null`) or an empty file is not read: the report is written into it after the verdict, so a FIFO needs a reader, or the run waits there. The run's own stdout (`--json /dev/stdout`, whether stdout is a file or a pipe) is refused with exit 2, because it carries the verdict.
- `conditions.css`, the kit's conditional rules (a kit rule with `when: "wide"` or `when: "short"`) under this project's own conditions: `wide` is `@media (width >= <layout.breakpoint.md>)` and `short` is `@media (height < <layout.shell.bar ÷ budgets.shell.max_pinned_share>)`, the breakpoint written as the source states it and the quotient at 12 significant digits (never rounded to a fixed number of decimals), each written only in the `@media` prelude (a custom property never applies in a media feature, so the condition is compiled, not read from `tokens.css`). Every declaration still reads `var(--dk-*)`. A source missing a leaf a condition needs gets no rule for that condition, and `compile-report.json` lists the leaf `undeclared` (whether or not a kit rule names the condition yet) and the condition under `conditions`. A stated value that cannot make a condition (a `max_pinned_share` outside (0, 1], an alias, a bar that is not a `px`, `rem` or `em` length (the units a guide breakpoint takes; `48%` and `48foo` are not; a breakpoint in any other unit is refused by the guide), a quotient that is not a positive finite length) never fails the compile: the condition reads `invalid` with its `reason`, and no rule is emitted for it. Load it after the kit's stylesheet (`kitCss()`): a conditional rule overrides a base rule of equal specificity only by coming later. A breakpoint in `theme.css` is likewise the source's literal (`--breakpoint-md: 768px`), so Tailwind's `md:` applies; 0.2.x wrote `var(--dk-layout-breakpoint-md)` there, which no media query can read.
- `design-budgets.json` (the `budgets` group and the craft bands as `draft` thresholds) and `visual-system.thresholds.json` (the `thresholds` group and `imagery.threshold.*`). Each entry carries `value`, `source` (`declared`, `draft` or `undeclared`), `check_version` (the first 16 hex of the sha256 of the check name, a newline and the JSON value) and `stage`. The two imagery thresholds `domain_spec/visual-system` lists as undeclared (`image_resolution_sufficient.min_effective`, `image_palette_within.max_delta_e`) are emitted as `undeclared` with a null value, never 0, unless the source states them.

**Stage is computed (D5).** `declared` for a declared or resolved value; `draft` for an authored or derived one; `shown` when `design/threshold-evidence.json` (`{"records":[{"check","check_version","injected_violation","failed":true}]}`) holds a failing record for that exact `check_version`. Changing the value changes the hash, so the record stops matching and the stage falls back to `draft` on the next compile. The compiler never reads a merge state; no stage is a gate. A leaf's `$extensions.qontinui.bound` (`max`, `min` or `none`) says which way it loosens; without it a leaf named `max`/`max_*` is a max bound and `min` likewise.

**Budgets keyed by register and role, with floors.** A budget row may be keyed by the register of the screen it bounds and, below that, by an audience role: `budgets.<family>.<leaf>` holds for every register and role (`*`), `budgets.<family>.<register>.<leaf>` for one register, and `budgets.<family>.<register>.<role>.<leaf>` for one role in that register. The registers are the design loop's brief registers, `operate`, `read`, `persuade` and `experience`; any other segment in that place is refused, as is a role id that is not lowercase `[a-z][a-z0-9_-]*` and a third key. A `min_*` row is a floor beside today's `max_*` ceilings (the leaf name, or an explicit `bound`, says which), and every row of one family and leaf must bound the same way, so an override cannot turn a floor into a ceiling. A row may state the viewport it is measured at (`"$extensions": {"qontinui": {"viewport": "1920x1080"}}`, budgets only). The viewport is part of the check: a row with one hashes `{"value": <value>, "viewport": {"width": <w>, "height": <h>}}` into its `check_version` (a row without one hashes its value alone, as before), so moving a floor to another viewport returns it to `draft`, and `diff --base` lists it as `MOVED ... (viewport changed)`, or `LOOSENED ... (viewport changed)` when only one side states a viewport and the value moved toward permissive. A register- or role-keyed row that states no viewport inherits the viewport of the row it overrides (its register's row, else the `*` row), recorded as `viewport_from`, hashed into its `check_version` and returned by `effectiveBudgets`: an absent viewport is unspecified, not a different one. The `shell` family stays unkeyed: the compiler reads `budgets.shell.max_pinned_share` itself for `conditions.css`, so a keyed shell row is refused rather than accepted and never applied. Each budget entry in `design-budgets.json` carries `family`, `measure`, `register` and `role` (`*` when unkeyed; a craft band is family `craft`), `viewport` when stated, and `reason` when the row is `undeclared` with one. The compiler carries a floor; it never measures one (the count a floor bounds, such as the records visible on a working screen, is the UI Bridge pass's), and a floor nobody has stated is `undeclared` with a null value, never 0. `effectiveBudgets(entries, register, role?)` returns the rows that hold for one screen: per family and leaf, the role's row, else the register's, else the `*` row; a row keyed to another register or role never applies. An unknown register throws rather than returning only the `*` rows. Because an override changes what a screen resolves to, `diff --base` also reports a NEW keyed row that is more permissive than the base row it overrides for that screen: `LOOSENED <check> <parent value> -> <new> (new override of <parent check>)`, and `-> undeclared` for a new undeclared override; a new override that states another viewport than its parent cannot be compared with it and is listed `MOVED` (one that states none inherits the parent's and is compared). An unknown register or a malformed role passed to `effectiveBudgets` throws. The example source carries the first floor, `budgets.density.operate.min_records_visible` = 15 at 1920x1080 (the console style guide's "Records visible at 1080p ≥ 15").

**A loosening is marked, never failed (D6).** `diff --base <ref>` compares the base's committed `design-budgets.json` and `visual-system.thresholds.json` with a fresh compile and prints `LOOSENED <check> <old> -> <new>` (a raised `max`, a lowered `min`, a removed or withdrawn bound); a change in a bound with no declared direction prints `MOVED`. It appends the same list to `$GITHUB_STEP_SUMMARY` when set and exits 0.

**`lint-classes <dir>`** closes the gap Probe 1 recorded: Tailwind v4 emits arbitrary values whatever `--*: initial` says. It reports, with file:line:column, arbitrary-value classes (`bg-[#f00]`, `p-[13px]`), arbitrary variants, and inline literal colours and lengths in `.tsx` files (comment lines are skipped). A line carrying `design-kit-exception: <id>` where `<id>` is an `exceptions` entry of the source is waived; an unknown id waives nothing and is itself a finding. Exit 1 on findings.

## The kit slice, the specimen and the state check (Phase 5)

`defineComponent({ name, props, states })` stores a component's states as data from the closed list `default | hover | focus-visible | active | disabled | loading | error | selected`. The slice is `Button`, `TextInput`, `Select`, `Checkbox`, `Switch`, `Tabs`, `Dialog` and `DataTable` over Radix (or the native element), plus the working-screen pattern `RecordListPage`, whose `empty`, `loading`, `error` and `filteredEmpty` props are required (omitting one is a compile error, proved by a `@ts-expect-error` fixture). Since 0.3.0 a second pattern, `AppShell`, is in the slice (below). The kit ships no skin: every declaration in `kitCss()` reads `var(--dk-*)` (a test reads every rule for a literal), so a source must provide the tokens the kit reads (`kitTokenContract()`; `design/language.dtcg.json` in this repo is a complete example whose identity groups are undeclared and whose structural groups are authored). Disabled is visibly different from enabled in every control. Components are imported from the package root; `@qontinui/design-kit/specimen` exports `generateSpecimen`. React 18 or 19 and the Radix packages are peers.

`design-kit specimen` writes a static `specimen.html` (no script): one cell per component, variant and state (56 for this slice), a design-system board of the compiled roles, scale, spacing, radius and motion, the `RecordListPage` states, `AppShell` in both variants (its narrow form: the specimen loads no `conditions.css`), and, when identity is undeclared, `data-design-identity="undeclared"` on `<html>` with a banner.

`design-kit check-states <url|file>` drives `ui-bridge-inject --exec-stdin` (the published `@qontinui/ui-bridge-wrapper`) with `getElementStateStyles` and writes `state-coverage.json`: per cell, `changedProperties` (a count), whether every changed value is token-derived, and `complete`.

- `hover` and `active` are forced on the cell's element. `disabled`, `loading`, `error` and `selected` are carried by the attribute the component reads, and the cell is compared with the same variant's default cell (visual properties only).
- **Token-derived** is decided by value: the door reports computed values, so a changed value is token-derived when each colour or length in it equals the computed value of some `--dk-*` custom property in the page (read through a probe element by `pageEvaluate`). A literal that equals no token is a `non-token-delta` finding; a literal that happens to equal a token value passes, which is the limit of the method.
- A changed property whose value has no colour or length (`cursor`) is ignored as `keyword`; one whose value contains `none` (`outline: 3px none <colour>`, which paints nothing) is ignored as `inert`. Both are listed in `ignoredProperties`, not counted.
- A measured cell with no counted change is a `no-delta` finding.
- `focus-visible` is not emulated by the published door at `@qontinui/ui-bridge` <0.56.0 (Probe 3; 0.56.0 emulates it, see 0.2.1 below, but `check-states` does not use that yet): those cells are `unknown(focus-visible-not-emulated)`, never a pass. Any other unknown (the door answered fewer steps than asked, an element is missing) exits 3.
- Token values are known only when every linked stylesheet loaded (the same check `validate-guide` runs) **and** the page declares a `--dk-*` token other than the kit's own `--dk-kit-states`. Otherwise every cell the door measured is `unknown(stylesheet-missing): <paths> did not load`, `unknown(stylesheet-pending): …`, `unknown(stylesheet-unreadable): …` or `unknown(no-token-values)` (or `unknown(instrument-cannot-read)` when the door did not answer the check), and `state-coverage.json` carries `stylesheets` (`requested`, `failed`, `unreadable`, `pending`).

## The app shell: `AppShell`

`AppShell` is the kit's second working-screen pattern (plan `2026-11-26-the-app-shell-is-never-derived-from-what-every-role-does-on-every-page`, Phase 3): the default shell of a new product, not a standard. A tenant's declared design (a customer's Figma, a design system of its own) replaces it, and the shell itself, what it holds and which role sees which entry, is derived as a surface under the tenant's `ux-priorities`, from what every role does on every page.

```tsx
<AppShell product="Shop" sections={sections} can={(p) => me.permissions.includes(p)} current="orders"
  account={{ name: me.name, role: me.roleLabel, items: [{ id: "out", label: "Sign out", href: "/logout" }] }}
  cart={{ label: "Cart", href: "/cart", count: 2 }}>
  {page}
</AppShell>
```

- **Forms.** At and above the source's `layout.breakpoint.md` (the compiled `wide` condition), `variant: "sidebar"` (the default) puts the navigation beside the content, in view while the content scrolls and scrolling within itself when it is taller than the viewport; `variant: "topbar"` pins one row of one control's height (`layout.shell.bar`) with the entries inline. Below it, a fixed bar of one control's height holds the product name, the account and cart controls and the menu control (`aria-expanded`, `aria-controls`), and the entries open in a menu panel. Escape closes an open menu and returns focus to its control. Scroll padding equals the pinned height, so a focused control is never hidden behind the bar. Where the bar would take more than `budgets.shell.max_pinned_share` of the height (the `short` condition, as at a high zoom), it unpins.
- **Permissions.** `sections` group the entries; `can(permission)` decides each `requires`. A denied entry is not rendered, or, with `whenDenied: "disable"` (which then requires a `reason`), rendered with `aria-disabled="true"` and its reason as visible text. A denied or emptied section is not rendered.
- **Account and cart.** The account control always shows the role; the name shows in it at the wide form and otherwise in its menu, beside the app's `items`; following an item closes the menu. The control is a menu toggle only where its menu holds something at that width: with `items`, at every width; with a name and no items, at the narrow form only (the wide form shows a static label); with a role alone, never. Nothing is shown for an absent field. The cart slot renders only when `cart` is passed.
- **Ids.** With `id="shop"`, the fixed controls are `shop-menu`, `shop-nav`, `shop-account`, `shop-account-menu` and `shop-cart`, and each kind of name has its own namespace: `shop-entry-<entry id>`, `shop-item-<item id>`, `shop-section-<section id>`. An entry named `cart` and an account item named `cart` never collide with each other or with the cart control. Without `id` the prefix is generated.
- Every declaration reads `var(--dk-*)` (`layout.shell.bar` and `layout.shell.sidebar` among them); the width and height switches are `wide` and `short` rules, so they reach a page only through the project's compiled `conditions.css`, which the page must load after `kitCss()`. The tests drive the component through the UI Bridge exec door at 1280 x 800, 360 x 740, 360 x 320 and 1280 x 400 (`test/app-shell.test.js`).

## The component index (Phase 6)

`design-kit index` writes, between `<!-- design-kit-index:start -->` and `<!-- design-kit-index:end -->` in the project's `CLAUDE.md` (appended when there are no markers), one entry per component: its JSDoc summary and `@use` / `@avoid` notes, its props read from the TypeScript source or declarations (the compiler API), its variants and states from the component data, and the tokens it reads. `index --check` exits 1 on drift or missing markers; a hand edit between the markers is overwritten by the next `index`. The index of the slice is at most 8,192 bytes, asserted as a literal; a component that pushes it past the limit gets trimmed JSDoc, never a higher limit. `typescript` is a peer of this verb.

Peers for the verbs that measure: `@qontinui/ui-bridge-wrapper` `>=0.12.0 <1`, `@qontinui/ui-bridge-headless` `>=0.7.0 <1`, `@qontinui/ui-bridge` `>=0.54.0 <1` (all optional; CI tests `0.88.0` and the `0.54.0` floor) and Playwright's Chromium (`npx playwright install chromium`). The tests that need Chromium skip locally with `unknown(instrument-cannot-force)` when it cannot run and fail under `CI`.

## Probe record (plan Phase 1), measured 2026-11-19

Node v24.19.0, npm 11.17.0, Chromium via Playwright 1.65.1.

**Probe 1, the exclusive theme** (`test/probe-exclusive-theme.test.js`, `tailwindcss` / `@tailwindcss/postcss` 4.3.x). Confirms every plan assumption. With `@theme { --*: initial; --color-surface: ...; --spacing: 4px }`: `bg-surface` and `p-3` are emitted; `bg-red-500`, `text-lg` and the `md:` variant are not. Without `--spacing`, `p-3` is not emitted. Arbitrary values (`bg-[#f00]`, `p-[13px]`) ARE emitted regardless. No plan assumption was contradicted, so Phase 2 emits breakpoints and the spacing base explicitly from the source. One addition: the compiler writes `@theme inline` and the theme variables read `var(--dk-*)`, which is why `tokens.css` must be imported too.

**Probe 2, delivery** (`test/probe-git-dependency.test.js`). Arm chosen: **`prepare` builds `dist/` on a git install; no tracked `dist/`, no registry**. `npm install github:qontinui/qontinui-design-kit#<sha>` was run against the real pushed repo with npm 11.17.0 at `2b5773de59d46066c71fbae598ba981788542f7f`; `dist/` was built and `import('@qontinui/design-kit')` loaded. Note: npm 11 prints `npm warn allow-scripts ... @qontinui/design-kit@0.1.0 (prepare: npm run build)`, a warning only on this version (the script still ran). If a later npm turns it into a block, the fallback in the plan applies: a tag whose commit carries `dist/`. The in-repo test installs a one-commit copy of the HEAD tree through a local `git+file://` URL (a CI checkout is shallow) so it holds before anything is pushed.

**Probe 3, the exec door** (`test/probe-exec-door.test.js`). `@qontinui/ui-bridge-wrapper@0.12.0` (with `@qontinui/ui-bridge@0.54.0`), `ui-bridge-inject --exec-stdin`, action `getElementStateStyles`. The door measures forced states: on the fixture button, `hover` changes `color, backgroundColor, outline`, `active` changes `backgroundColor`, `disabled` changes `opacity`, and a rule-less control reports an empty change set for `hover` and `active`. Three facts differ from, or add to, the plan's wording:
- The result shape is `result.stateStyles[].diffFromDefault`, not a `changes` set.
- The door's state vocabulary is `hover | focus | active | disabled`. A `focus-visible` request is dropped (only `default` comes back): **`focus-visible-not-emulated`** (true at `@qontinui/ui-bridge` <0.56.0; 0.56.0 emulates it, see the 0.2.1 changelog). `focus` does report an `outline` change, but it cannot be told apart from `:focus`, so Phase 5 records `focus-visible` cells as `unknown(focus-visible-not-emulated)`.
- A bare `npx @qontinui/ui-bridge-wrapper@0.12.0` does NOT work: `ui-bridge-inject` needs the optional `@qontinui/ui-bridge-headless` peer (and Playwright's Chromium). This repo pins `@qontinui/ui-bridge-wrapper@0.12.0` and `@qontinui/ui-bridge-headless@0.7.0` as exact devDependencies and runs the local bin. CI provisions Chromium (`npx playwright install --with-deps chromium`).
If Chromium cannot run on a machine, the Probe 3 test is skipped with the explicit result `unknown(instrument-cannot-force)`, which is not a pass; under `CI` the same condition fails instead.

## Development

```sh
npm ci
npx playwright install --with-deps chromium
npm run typecheck && npm run lint && npm test
```

`npm test` builds `dist/` first. The adapter tests build `@qontinui/design-tokens` at `415be45` from a clone of `$DESIGN_TOKENS_REPO` (a sibling `../qontinui-design-tokens` checkout, else GitHub) into `.dk-cache/`.

## Changelog

### 0.7.0 (2027-01-02)

Plan `2027-01-01-every-ui-project-keeps-style-and-media-in-one-layout-and-the-overview-shows-it`. A minor bump under 0.x because a command refuses options it accepted before. Every file `compile` writes is unchanged for a manifest that 0.6.0 accepted.

- **`excluded` has the reason `published_page`**, for a finished page that another tool publishes into a repo. Its pictures had to be declared with an origin and a licence that the repo cannot know, and each publish was drift in `compiled.json`.
- **The to-do list of `assets init` names `provider`** for a hosted font.
- **`assets check` counts the font files whose `family` is not written**, and `assets init` asks for it. Such a file is listed under no typeface in `compiled.json`, and nothing said so.
- **`assets` refuses `--out`, `--file` and `--kit-dir`**, which it ignored.
- New exports: `LIBRARY_KINDS`, `MANAGED_FORMATS` and the types `ExcludeReason`, `LibraryKind`, `Licence` and `ManagedFormat`.
- New type exports for the options and results of the asset functions: `ManifestLocation`, `ParseOptions`, `CheckOptions`, `CheckResult`, `InitOptions`, `InitResult` and `SyncResult`.
- Every type an exported signature names is now exported too, such as `KitEntry`, `TokenPackage` and `Move`. The model's `Entry` is exported as `ModelEntry` and a leaf's `Source` as `LeafSource`. New value exports beside them: `IMPORT_GROUPS`, `VALUE_TYPES` and `WITHOUT_PARTS`.

### 0.6.0 (2027-01-02)

Plan `2027-01-01-every-ui-project-keeps-style-and-media-in-one-layout-and-the-overview-shows-it`, after the first apps adopted 0.5.0. A minor bump under 0.x because `design/compiled.json` changes: run `design-kit compile` once after the upgrade.

- **A hosted font can name its `provider`** in `libraries` of `design/assets.json`. The one value is `google-fonts`. `compiled.json` carries it, or `null`.
- **`without` can name one colour role** (`color.role.link`). An app without a link read "interface colours: undecided", although every colour it shows was known. What `without` names is left out of the report's `undeclared` and `identity.state`, of the same two in `tokens.ts`, and of the specimen's banner.
- **A logo can be in use without being decided**: `"identity": { "logo": "<path>", "state": "in_use" }`. Every named logo read as decided, also one that nobody had decided.
- **The words for undecided colours are true for every kind of app.** They said "the browser's own colours", also for a phone app. They now say "the device's own colours".
- **A checkout with CRLF line endings is no drift.** On Windows with `core.autocrlf=true`, `compile --check` reported every output.
- New exports: `FONT_PROVIDERS` and the type `FontProvider`.

### 0.5.0 (2027-01-01)

Plan `2027-01-01-every-ui-project-keeps-style-and-media-in-one-layout-and-the-overview-shows-it`, Phase 1. A minor bump under 0.x because **`compile --check` now fails until `design/compiled.json` is committed**: run `design-kit compile` once after the upgrade. A product that commits the component index also runs `design-kit index` again, because `AppShell`'s description changed and `index --check` reports drift until then. Apart from that index, every output that 0.4.1 wrote is unchanged for a source that uses none of the new keys (compared byte for byte on qontinui-web, qontinui-runner and the runner's `react-ui-bridge` template).

- **`design/assets.json`**, a manifest of an app's media files, and `design-kit assets init`, `sync` and `check`. The JSON Schema and the closed list of media types are in the package under `schema/`.
- **`design/compiled.json`**, the look and the media of an app in one file, written by `compile` beside the source and compared by `compile --check`.
- **The source `in_use(<repo>@<sha>)`**: a value that ships and that nobody decided. `identity.state` in the report and in `tokens.ts` can now be `in_use` too, and the specimen shows a banner for it.
- **`main_colours` and `without`** in the source's `$extensions.qontinui`.
- **In a git hook, `diff --base` and an import with a `ref` no longer follow the hook's `GIT_DIR`.** In a hook of a linked worktree, `diff --base` did not find the files of an app in a subfolder, and the first `compile` of such an import could check out the caller's own repo.
- New exports: `checkAssets`, `initAssets`, `syncAssets`, `parseAssets`, `compileStyle`, `writeCompiled`, `compiledDrift`, `bytesMatch`, the constants `MEDIA_TYPE_TABLE`, `MEDIA_ROOTS`, `LOOK_PARTS`, `LOOK_STATES` and the closed lists of the manifest, and the types `AssetsDocument`, `CompiledStyle` and their parts.

### 0.4.1 (2026-12-22)

- **`validate-guide` reads `@qontinui/ui-bridge` 0.88.0's verdicts.** 0.88.0 replaced the boolean `passed` on a style rule's result with a three-state `outcome`, inside the peer range this kit declares, so kits 0.2.1 through 0.4.0 reported every rule on every element as failed under it. Both shapes are read now. An `unknown` outcome is reported beside the failures with its code (`unknown(input_missing): ...`), so a button that declares no states still fails. A verdict with neither field is refused rather than read as a failure.
- **The devDependency `@qontinui/ui-bridge` is `0.88.0`** (was `0.56.0`); CI still runs the suite a second time on the `0.54.0` floor.

### 0.4.0 (2026-12-04)

Plan `2026-11-21-design-kit-compiler-gaps-and-the-unrequired-design-guide-check`, Phase 12 (budgets keyed by register and role, with floors for working screens). A minor bump under 0.x because a source the parser accepted before can now be refused:

- **Budget rows can be keyed by register and role** (`budgets.<family>[.<register>[.<role>]].<leaf>`), and `effectiveBudgets()` resolves the rows for one register and role. **Refused now:** a leaf directly under `budgets` with no family, a register or role key on the `shell` family, a segment after the family that is not `operate`, `read`, `persuade` or `experience`, a malformed role id, more than two keys, and keyed rows of one family and leaf that disagree on their bound. Every consumer source read on 2026-12-04 (qontinui-web, qontinui-runner: `budgets.density.max_interactive_per_viewport`, `budgets.first_viewport.max_text_blocks`) still compiles unchanged.
- **`design-budgets.json` entries gain `family`, `measure`, `register` and `role`**, plus `viewport` (from the new `$extensions.qontinui.viewport`, budgets only) and `reason` (an `undeclared` row's own reason). Existing fields and `check_version` are unchanged, so no stage moves.
- **Floors.** `min_*` budget rows sit beside the `max_*` ceilings; `diff --base` already reported a lowered `min` as `LOOSENED`, and now has a test for a register-keyed floor. The example source carries `budgets.density.operate.min_records_visible` = 15 at 1920x1080, stage `draft`.
- **`diff --base` sees the new grammar.** A new register- or role-keyed row more permissive than the base row it overrides is `LOOSENED` (`... (new override of <parent>)`); a new undeclared override is `LOOSENED ... -> undeclared`; a budget whose viewport moved is `MOVED ... (viewport changed)`, whatever its value did, as is a new override at another viewport than its parent.
- **A keyed row with no viewport inherits its parent's** (`viewport_from` names the row it came from).
- **A stated viewport enters `check_version`** (`{"value", "viewport"}` is hashed); rows without a viewport hash exactly as before, so no existing stage moves.
- **The `shell` family is refused a key**: the compiler reads `budgets.shell.max_pinned_share` unkeyed.
- New exports: `effectiveBudgets`, `parseBudgetKey`, `BUDGET_REGISTERS`, `ANY`, and the types `BudgetKey`, `BudgetRegister`, `Viewport`.

### 0.3.0 (2026-11-27)

Plan `2026-11-26-the-app-shell-is-never-derived-from-what-every-role-does-on-every-page`, Phases 1 and 3:

- **A new compiled output, `conditions.css`** (Phase 1). `design-kit compile` writes the kit's conditional rules (`when: "wide"` / `when: "short"`) under the project's own breakpoint and height values. **Every consumer must load it after the kit's stylesheet (`kitCss()`)**: its rules override base rules of equal specificity only by coming later, so a page that loads it first, or through a stylesheet imported before `kitCss()`, silently keeps the narrow form at every width. The source gains `layout.shell.bar`, `layout.shell.sidebar` and `budgets.shell.max_pinned_share`; a source without them gets no rule for the condition and the leaf listed `undeclared`. `theme.css` now writes each breakpoint as the source's literal, so Tailwind's `md:` applies.
- **`AppShell`**, the second working-screen pattern (Phase 3, above), with its prop types `AppShellProps`, `AppShellSection`, `AppShellEntry`, `AppShellAccount`, `AppShellCart` and `AppShellLink`. The specimen renders it in both variants.

### 0.2.1 (2026-11-25)

Plan `2026-11-25-runner-kit-tool-and-template-pins-drift-from-the-kit-peer`, Phase 1. No verdict or API changes; only the peer declarations move:

- **The UI Bridge peers are ranges, not exact versions.** `@qontinui/ui-bridge` `>=0.54.0 <1` (was `0.54.0`), `@qontinui/ui-bridge-headless` `>=0.7.0 <1` (was `0.7.0`), `@qontinui/ui-bridge-wrapper` `>=0.12.0 <1` (was `0.12.0`); all three stay optional. The consumer, not the kit, pins the exact tested combination: the runner's new-project template pins its own `@qontinui/ui-bridge` and its `design-guide` CI job runs `validate-guide` over exactly that version. With an exact `0.54.0` peer, every runner scaffold that pins `@qontinui/ui-bridge@0.56.0` failed `npm install` with `ERESOLVE`, and each runner floor bump would have needed a kit release first; with the range it does not.
- **The devDependency `@qontinui/ui-bridge` is `0.56.0`** (was `0.54.0`). 0.56.0 changed the colour grammar of `@qontinui/ui-bridge/specs`, the module `validate-guide` imports. CI runs the suite twice: against the `0.56.0` devDependency, then, as the job's last step, against the `0.54.0` floor (it checks the installed version is `0.54.0`, runs `npm test`, and restores with `npm ci`). The `0.54.0` floor and the `0.56.0` devDependency are tested; a later 0.x within the range is claimed, not tested.
- **Measured with 0.56.0 (2026-11-25): the exec door now emulates `focus-visible`.** Probe 3's finding that a `focus-visible` request is dropped holds at 0.54.0 and 0.55.0 (both measured); 0.56.0 is the first version that emulates it. Under 0.56.0 the styled fixture button reports its authored `:focus-visible` outline and a rule-less control reports Chromium's default ring, so `test/probe-exec-door.test.js` asserts whichever behaviour the installed version has. `check-states` is unchanged: it still records every `focus-visible` cell as `unknown(focus-visible-not-emulated)`, which stays true at the 0.54.0 floor of the range.

### 0.2.0

Plan `2026-11-21-design-kit-compiler-gaps-and-the-unrequired-design-guide-check`, Phases 2 to 5. A minor bump under 0.x because verdicts change (D4). Each change a consumer's CI can see:

- **`validate-guide`: a missing stylesheet exits 3, not 0 or 1.** A page whose linked or `@import`-ed stylesheet did not load (a `.css` 404 from the kit's file server, or a request resource timing reports at status 400 or above or with a content type other than `text/css`, which is what catches a 404 or a dev server's HTML fallback on a URL target, or a sheet sent as `application/octet-stream` (a visible status, no reported type, no rules), or a link with no sheet despite a response) now exits 3 `unknown(stylesheet-missing): <paths> did not load`. 0.1.x evaluated the browser defaults and returned a pass or a fail. A favicon, image or font 404 does not count, and a `disabled` link is skipped; a `.css` request that fails counts even when no applied sheet asked for it (a `<link rel="preload" as="style">` to a missing file): the kit's own server records it for a file target, and the page's resource timing for a `.css` a `<link>` requested on a URL target, so such a page reads UNKNOWN either way. A link or `@import` still loading when the page is read exits 3 `unknown(stylesheet-pending)`, and a sheet fetched from another origin without CORS (no `crossorigin` attribute on the link, or no `Access-Control-Allow-Origin` from its server) exits 3 `unknown(stylesheet-unreadable)` (0.1.x evaluated both). The report gains `stylesheets: { requested, failed, unreadable, pending }` and `target`.
- **`validate-guide`: a redirected target exits 3, not 0 or 1.** When the page the browser ended on has another origin or path than the target (a redirect to a login page, a trailing slash added or dropped), the run is `unknown(redirected)`, naming that page. 0.1.x gave the verdict of whatever page the redirect served, filed under the target.
- **`check-states`: tokens behind `@import` or inside `@layer`, `@media` or `@supports` are read.** 0.1.x read only a sheet's top-level rules, so a specimen whose tokens sat in such a rule measured its deltas as non-token findings (exit 1); it now measures them (exit 0). Nesting is read down to 17 levels.
- **`check-states`: a missing token sheet, or a page with no token, is UNKNOWN (exit 3), not measured.** Token values are known only when every linked sheet loaded and the page declares a `--dk-*` token other than the kit's own `--dk-kit-states`. In 0.1.x `--dk-kit-states` alone counted as "tokens loaded", so a sheetless page was measured and usually exited 1 on `no-delta` findings. Every cell the door measured is now `unknown(stylesheet-missing)`, `unknown(stylesheet-pending)`, `unknown(stylesheet-unreadable)` or `unknown(no-token-values)` (or `unknown(instrument-cannot-read)` when the door does not answer the check); `state-coverage.json` gains `stylesheets`, and the CLI prints the unknown reason before `unknown(nothing-measured)`.
- **API: `Entry` gains a required `resolvedCss`.** The exported `buildGuide()` reads it (the guide lists resolved values), so an entry built by hand in the 0.1.x shape, with `css` only, now throws; entries from `compileSource` carry it.
- **API: the exported `canonical()` no longer converts an `em` length.** `canonical("1em")` returns `"1em"` (0.1.x: `"16px"`); the new `atRoot()` keeps the 0.1.x conversion. A consumer calling `canonical` on its own values sees the change. The exported `headingSizes()` now orders `rem` and `em` steps at 16px (0.1.x read only `px`, so a `rem` body step returned the whole scale), and reads a bare `0` body step as 0px, so the heading rule lists the convertible steps above it instead of the whole scale.
- **Guide `letterSpacings` (any `em` length) stay `em`.** 0.1.x converted `em` to px at a fixed 16px root (`0.025em` listed as `0.4px`). `rem` is still px at the 16px root, and so are `em` font sizes, spacing steps and radii, exactly as in 0.1.x. Tracking and line heights keep `em` (0.1.x listed an `em` line height in px too, e.g. `1.5em` as `24px`), so a committed guide whose source has `em` tracking or line heights drifts (`compile --check` exits 1) until it is recompiled. Breakpoints stay px: a media query resolves `em` against the initial 16px, so `48em` is `768`. A bare `0` breakpoint is accepted (0.1.x dropped it, so a source with one gains it in its guide and `compile --check` drifts once). A breakpoint stated as a bare number (`768`) or in any other unit (`50vw`) now refuses the source (exit 2, naming the leaf) for every compile-based verb (`compile`, `status`, `specimen`, `diff`); 0.1.x dropped it from the guide silently.
- **A shadow can name a colour.** An alias in a field of a shadow object, or an element of a shadow array, now resolves, provided it names a leaf of that field's type (`color` a colour; `offsetX`, `offsetY`, `blur` and `spread` a dimension; an array element a one-layer shadow; `inset` never): `tokens.css` writes the colour's variable (`var(--dk-color-glow-primary)`), the guide's `tokens.shadows` and `tokens.ts` the resolved value. 0.1.x wrote the literal `{color.glow.primary}` text and exited 0. Such an alias that names no leaf, an undeclared leaf, a leaf in a group that emits no variable, a leaf of the wrong type, or (as an array element) a shadow array of more than one layer (a string shadow is taken as written, layers and all), an alias cycle through a field, and an alias embedded in a longer string now exit 2. A shadow array renders as a comma-separated list (0.1.x refused it as "not a dimension"), `inset: true` is honoured, and a non-boolean `inset` (which 0.1.x ignored, rendering an outer shadow) or a layer with no `color` (which 0.1.x rendered as `undefined`) exits 2. The single-light-source band reads every layer of an array shadow. An alias inside any other composite value (a font-family list, a cubic-bezier) exits 2, and so does an alias embedded in any string value other than a `string` leaf (e.g. `color-mix(in oklab, {color.brand} 8%, Canvas)`); 0.1.x passed both through as literal text.
- **The adapter imports `fontWeights`, `lineHeights` and `letterSpacings`.** A source asking for them compiled to exit 2 at parse in 0.1.x; they now resolve to `type.weight.*`, `type.leading.*` and `type.tracking.*`. A `letterSpacings` value that is not `<number>em`, or a `fontWeights` / `lineHeights` value that is not a number, exits 2, naming the key. The package's 1 / 1.1 / 1.15 line heights list under `out_of_band`, not as errors. **An import with no `groups` now reads these three groups too:** a groups-less source compiled at `415be45` or later gains `type.weight.*`, `type.leading.*` and `type.tracking.*` leaves and three `out_of_band` line heights, so its committed outputs drift until recompiled (`compile --check` exits 1). A groups-less import of a ref older than `415be45`, which lacks the three groups, gains the undeclared anchors `type.weight`, `type.leading` and `type.tracking` in its compile report instead, so it drifts too. List the groups explicitly to keep the 0.1.x set.
- **An undeclared leaf's `reason` reaches the report.** `$extensions.qontinui.reason` on an `undeclared` leaf replaces "stated undeclared in the source" in the compile report; a `reason` on any other source, or an empty one, exits 2 (0.1.x ignored it).
- **New flags:** `validate-guide --storage-state <file>` (passed to the wrapper; a file that is unreadable, or is not a JSON object with `cookies` and `origins` arrays, exits 2) and `--json <file>` (`schema: 1`; written on exit 0, 1 and 3, with the `unknown(...)` reason and null for everything a run that stopped before evaluating never reached; a run refused with exit 2 first removes an earlier report at that path too, unless the argv names no resolvable report: `--root` or `--json` with no value or an empty one, either spelled `--root=<dir>` / `--json=<file>`, or another word before `validate-guide`; a `--json` naming an input, or any file that is not an earlier report, is refused, not removed; a report that cannot be written exits 2 after the verdict is printed). Either flag on another command exits 2.

## Licence

MIT. A kit compiled into someone else's app cannot be AGPL (decision record `design-kit-is-mit-licensed`).

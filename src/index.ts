/** The package name, exported so a consumer (and the delivery probe) can tell the module loaded. */
export const designKitName = "@qontinui/design-kit";

export { compileSource, driftedOutputs, writeOutputs, OUTPUT_FILES } from "./compile/compile.js";
export type { CompileOptions, CompileReport, CompileResult } from "./compile/compile.js";
// The types those name in their fields.
export type { GroupReport, GroupState, InUseEntry, ProvenanceEntry, SourceCounts, UndeclaredEntry } from "./compile/state.js";
export type { Entry as ModelEntry, IdentityState } from "./compile/model.js";
export type { OutOfBand } from "./compile/bands.js";
// The kit's width and height conditions, compiled per project into conditions.css.
export { computedLength, conditionsOf, emitConditions, CONDITION_LEAVES } from "./emit/conditions.js";
export type { ConditionalSource, ConditionsReport, ConditionState } from "./emit/conditions.js";
// The look and the media of an app: design/assets.json in, design/compiled.json out.
export { COMPILED_FILE, compiledDrift, compileStyle, writeCompiled } from "./compile/style.js";
export type { StyleOutcome } from "./compile/style.js";
export { COMPILED_SCHEMA_VERSION, LOOK_PARTS, LOOK_STATES, PLACEMENTS } from "./assets/compiled-types.js";
export type {
  CompiledExclusion,
  CompiledLeaf,
  CompiledLibrary,
  CompiledMedia,
  CompiledStyle,
  LookPart,
  LookPartId,
  LookState,
  MainColour,
  Placement,
  Typeface,
} from "./assets/compiled-types.js";
export { CATEGORIES, MEDIA_TYPES, MEDIA_TYPE_TABLE } from "./assets/media-types.js";
export type { Category, MediaType, MediaTypeRow } from "./assets/media-types.js";
export { ASSETS_SCHEMA_VERSION, EXCLUDE_REASONS, FONT_PROVIDERS, FRAMEWORKS, LIBRARY_KINDS, LICENCE_WORDS, MANAGED_FORMATS, ORIGINS } from "./assets/types.js";
export type { AssetFile, AssetsDocument, AssetsManifest, ExcludeReason, Exclusion, FontProvider, Framework, FrameworkPlacedFile, Library, LibraryKind, Licence, LogoIdentity, ManagedDirectory, ManagedFormat, NoAppsManifest, Origin } from "./assets/types.js";
export { ManifestError, formatFinding } from "./assets/findings.js";
export type { Finding as AssetsFinding } from "./assets/findings.js";
export { parseAssets } from "./assets/manifest.js";
export type { ManifestLocation, ParseOptions } from "./assets/manifest.js";
export { MEDIA_ROOTS } from "./assets/layout.js";
export { bytesMatch } from "./assets/recognise.js";
export { checkAssets } from "./assets/check.js";
export type { CheckOptions, CheckResult } from "./assets/check.js";
export { initAssets } from "./assets/init.js";
export type { InitOptions, InitResult } from "./assets/init.js";
export { syncAssets } from "./assets/sync.js";
export type { SyncResult } from "./assets/sync.js";
export { parseSource } from "./source/parse.js";
export { SourceError, GROUPS, IMPORT_GROUPS, VALUE_TYPES, WITHOUT_PARTS } from "./source/schema.js";
export type { DesignSource, Leaf, GroupName, MainColourSpec, SourceKind } from "./source/schema.js";
export type { CraftInputs, DeriveSpec, ImportGroup, ImportSpec, Source as LeafSource, ValueType, WithoutKey, WithoutPart } from "./source/schema.js";
export * as craft from "./craft/arithmetic.js";
export { loadTokenPackage, tokenLeaves, TOKEN_PACKAGE } from "./adapters/design-tokens.js";
export type { AdapterResult, LoadContext, TokenPackage } from "./adapters/design-tokens.js";

// Phase 4: the guide, budgets and thresholds, the computed stage, the diff and the class lint.
export { buildGuide, emitGuide, guideFileName, canonical, atRoot, headingSizes, GUIDE_VERSION } from "./emit/guide.js";
export type { StyleGuideConfig, StyleRule, StyleConstraint, DesignTokens } from "./emit/guide.js";
export type { GuideLook } from "./emit/guide.js";
export { budgetEntries, effectiveBudgets, emitBudgets, emitThresholds, UNDECLARED_IMAGERY_THRESHOLDS } from "./emit/budgets.js";
export { ANY, BUDGET_REGISTERS, parseBudgetKey } from "./source/budget-key.js";
export type { BudgetKey, BudgetRegister, Viewport } from "./source/budget-key.js";
export type { ThresholdEntry } from "./emit/budgets.js";
export type { BudgetFiles } from "./emit/budgets.js";
export { checkVersion, stageOf, sourceOf, boundOf, loadEvidence } from "./threshold/stage.js";
export type { Stage, Evidence, EvidenceRecord } from "./threshold/stage.js";
export type { Bound, ThresholdSource } from "./threshold/stage.js";
export { compareBounds, formatMove } from "./diff/diff.js";
export type { Move } from "./diff/diff.js";
export { lintText, lintDir } from "./lint/classes.js";
export type { Finding } from "./lint/classes.js";
export type { FindingRule } from "./lint/classes.js";

// Phase 5: states as data and the kit slice. Components are exported by name.
export { defineComponent, STATES, variantsOf } from "./kit/define.js";
export type { ComponentDef, State } from "./kit/define.js";
export { CONDITIONS } from "./kit/style.js";
export type { Condition, Rule } from "./kit/style.js";
export type { Decls } from "./kit/style.js";
export { COMPONENTS, PATTERNS, ALL, kitCss, kitTokenContract, tokensOf } from "./kit/registry.js";
export type { KitEntry } from "./kit/registry.js";
export type { ComponentStyles } from "./kit/style.js";
export { Button } from "./kit/button.js";
export type { ButtonProps } from "./kit/button.js";
export { TextInput } from "./kit/text-input.js";
export type { TextInputProps } from "./kit/text-input.js";
export { Select } from "./kit/select.js";
export type { SelectProps, SelectOption } from "./kit/select.js";
export { Checkbox } from "./kit/checkbox.js";
export type { CheckboxProps } from "./kit/checkbox.js";
export { Switch } from "./kit/switch.js";
export type { SwitchProps } from "./kit/switch.js";
export { Tabs } from "./kit/tabs.js";
export type { TabsProps, TabItem } from "./kit/tabs.js";
export { Dialog } from "./kit/dialog.js";
export type { DialogProps } from "./kit/dialog.js";
export { DataTable } from "./kit/data-table.js";
export type { DataTableProps, DataTableColumn } from "./kit/data-table.js";
export { RecordListPage } from "./kit/record-list-page.js";
export type { RecordListPageProps } from "./kit/record-list-page.js";
export { AppShell } from "./kit/app-shell.js";
export type { AppShellProps, AppShellSection, AppShellEntry, AppShellAccount, AppShellCart, AppShellLink } from "./kit/app-shell.js";

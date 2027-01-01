export { appMeta, type PublicAppMeta } from "./config"
export {
  APP_ID,
  TARGET_APP_HEADER,
  createAppTreaty,
  extractTreatyErrorMessage,
  type AppTreatyClient,
  type CreateAppTreatyOptions,
} from "./treaty"
export { reliquaryI18n, useReliquaryI18n } from "./i18n"

// Reliquary v2 Engine & Inline Editor
export { Reliquary, type ReliquaryProps } from "./engine/reliquary"
export {
  ReliquaryRuntimeProvider,
  useReliquaryRuntime,
  type ReliquaryRuntimeContextValue,
  type ReliquaryRuntimeProviderProps,
} from "./engine/runtime-store"
export {
  containsTemplateBinding,
  evaluateExpression,
  evaluateExpressionStrict,
  extractTemplateExpressions,
  listSafePipes,
  parseExpression,
  resolveBindingValue,
  resolveTemplateString,
  validateExpression,
} from "./engine/expression-ast"
export {
  FORBIDDEN_IDENTIFIERS,
  FORBIDDEN_PROP_NAMES,
  MAX_ACTION_STEPS,
  MAX_AST_DEPTH,
  MAX_AST_NODES,
  MAX_EACH_ITEMS,
  MAX_EXPR_LENGTH,
  MAX_TREE_DEPTH,
  MAX_TREE_NODES,
  ReliquarySecurityError,
  assertResolvedApiPathAllowed,
  isForbiddenKey,
  isPlainObject,
  isReadOnlyMethod,
  isSafeHttpUrl,
  normalizeApiPath,
  sanitizeComponentProps,
  sanitizeUrlValue,
  validateApiQueryPolicy,
} from "./engine/security"
export {
  collectInlineTranslations,
  createNodeFromManifest,
  createNodeId,
  deleteNodeByPath,
  duplicateNodeByPath,
  getManifestEntry,
  getNodeByPath,
  insertChildNode,
  insertNodeAdjacent,
  moveNodeByPath,
  normalizeNodeIds,
  resolveTranslatableText,
  updateNodeByPath,
  upgradeSchemaToV2,
  validateReliquarySchema,
} from "./engine/ast-utils"
export { executeReliquaryQuery, type QueryExecutionResult } from "./engine/query-runner"
export {
  extractObjectPaths,
  fetchAppOpenApiEndpoints,
  fetchDiscoveredApps,
  type DiscoveredAppSummary,
  type DiscoveredOpenApiEndpoint,
} from "./engine/openapi-discovery"
export { RELIQUARY_TEMPLATES, type ReliquaryTemplate } from "./engine/templates"
export {
  isReliquarySlot,
  isReliquaryTranslatable,
  type NodePath,
  type NodeRepeatDirective,
  type ReliquaryActionStep,
  type ReliquaryApiQuery,
  type ReliquaryChild,
  type ReliquaryEditSubMode,
  type ReliquaryEvaluationScope,
  type ReliquaryHttpMethod,
  type ReliquaryI18nConfig,
  type ReliquaryMeta,
  type ReliquaryNode,
  type ReliquaryPageConfig,
  type ReliquaryQueryState,
  type ReliquaryQueryTrigger,
  type ReliquarySchema,
  type ReliquarySchemaV1,
  type ReliquarySlotValue,
  type ReliquaryStateVar,
  type ReliquaryStateVarType,
  type ReliquaryTranslatableValue,
  type TranslatableString,
} from "./engine/types"

// Registry & Providers
export {
  GENERATED_COMPONENT_MANIFEST,
  GENERATED_REGISTRY_STATS,
  type GeneratedComponentEntry,
  type GeneratedPropKind,
  type GeneratedPropSchema,
} from "./registry/generated-manifest"
export {
  getAvailableSourceApps,
  getComponentManifest,
  loadLibModule,
  resolveSyncComponent,
  type ReliquaryLibLoaders,
  type ReliquaryModuleLoader,
  type ReliquaryProviderRegistration,
} from "./registry/registry-runtime"
export {
  ReliquaryNodeErrorBoundary,
  ReliquaryProviderHost,
  type ReliquaryNodeErrorBoundaryProps,
  type ReliquaryProviderHostProps,
} from "./registry/provider-host"

export type { App as ReliquaryApp } from "../../Elysia/src/app"

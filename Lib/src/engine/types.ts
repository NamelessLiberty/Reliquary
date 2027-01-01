export interface ReliquarySlotValue {
  $slot: ReliquaryNode | ReliquaryNode[]
}

export interface ReliquaryTranslatableValue {
  /** Locale code -> translated text (e.g. { en: "Hello", ja: "こんにちは" }) */
  $t: Record<string, string>
  /** Optional dictionary key link inside schema.i18n.messages */
  key?: string
}

export type TranslatableString = string | ReliquaryTranslatableValue

export interface NodeRepeatDirective {
  /** Safe expression evaluating to an array (e.g. "results.search.items" or "state.todos") */
  source: string
  /** Loop item variable name (e.g. "item") */
  as: string
  /** Optional loop index variable name (e.g. "idx") */
  indexAs?: string
  /** Optional key expression per item (e.g. "item.id") */
  keyExpr?: string
}

export type ReliquaryActionStep =
  | { id: string; kind: "setState"; target: string; valueExpr: string }
  | { id: string; kind: "toggleState"; target: string }
  | { id: string; kind: "resetState"; target?: string }
  | { id: string; kind: "runQuery"; queryId: string; assignErrorTo?: string }
  | {
      id: string
      kind: "toast"
      message: TranslatableString
      priority?: "low" | "medium" | "high" | "ultra" | "none"
    }
  | { id: string; kind: "copy"; valueExpr: string }
  | { id: string; kind: "navigate"; hrefExpr: string; external?: boolean }
  | {
      id: string
      kind: "if"
      conditionExpr: string
      thenSteps: ReliquaryActionStep[]
      elseSteps?: ReliquaryActionStep[]
    }

export type ReliquaryStateVarType = "string" | "number" | "boolean" | "object" | "array"

export interface ReliquaryStateVar {
  name: string
  type: ReliquaryStateVarType
  initialValue: unknown
  persist?: "none" | "session" | "local" | "url"
}

export type ReliquaryHttpMethod = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE"

export type ReliquaryQueryTrigger = "onLoad" | "onDepsChange" | "manual"

export interface ReliquaryApiQuery {
  /** Variable key exposed at results.<id> and queries.<id> */
  id: string
  /** Discovered NamelessLiberty Elysia app id sent via x-target-app */
  targetAppId: string
  method: ReliquaryHttpMethod
  /** Relative path on the target Elysia app (e.g. "/auth/me"), supports {{ ... }} */
  path: string
  /** Query string params, values support {{ ... }} */
  queryParams?: Record<string, string>
  /** Optional JSON request body template for POST/PUT/PATCH/DELETE */
  bodyTemplate?: unknown
  /** onLoad/onDepsChange strictly require GET or HEAD */
  trigger: ReliquaryQueryTrigger
  /** Optional AST expression projecting the response JSON into results.<id> */
  transformExpr?: string
  /** Require confirmation dialog before running mutating requests */
  requireConfirm?: boolean
}

export interface ReliquaryPageConfig {
  /** App IDs whose React context providers wrap this page canvas (e.g. ["akaromi"]) */
  enabledProviders: string[]
  /** Toggle showing raw *Provider nodes in the Edit Mode component picker */
  showProviderComponents?: boolean
  maxWidth?: "sm" | "md" | "lg" | "xl" | "2xl" | "full"
  padding?: "none" | "s" | "m" | "l" | "page"
}

export interface ReliquaryI18nConfig {
  defaultLocale: string
  enabledLocales: string[]
  /** locale -> { key: translated string } */
  messages: Record<string, Record<string, string>>
}

export interface ReliquaryMeta {
  title?: TranslatableString
  description?: TranslatableString
  icon?: string
}

export type ReliquaryChild = ReliquaryNode | string | number | ReliquaryTranslatableValue

export interface ReliquaryNode {
  id: string
  /** Registry key (e.g. "Card", "Button", "akaromi:PasswordGenerator") */
  type: string
  label?: string
  /** Zero-eval conditional visibility expression */
  $if?: string
  /** Zero-eval array repeater directive */
  $each?: NodeRepeatDirective
  /** Component props (static values, "{{ ... }}" strings, ReliquarySlotValue, ReliquaryTranslatableValue) */
  props?: Record<string, unknown>
  /** Structured event action chains keyed by event prop name (onClick, onChange, onValueChange, etc.) */
  events?: Record<string, ReliquaryActionStep[]>
  children?: ReliquaryChild[]
}

export interface ReliquarySchema {
  version: 2
  meta?: ReliquaryMeta
  config?: ReliquaryPageConfig
  state?: ReliquaryStateVar[]
  queries?: ReliquaryApiQuery[]
  i18n?: ReliquaryI18nConfig
  root: ReliquaryNode
}

export interface ReliquarySchemaV1 {
  version: 1
  meta?: { title?: string; description?: string; icon?: string }
  root: Omit<ReliquaryNode, "id"> & { id?: string }
}

export type NodePath = number[]

export type ReliquaryEditSubMode = "build" | "interact"

export interface ReliquaryQueryState {
  data: unknown
  loading: boolean
  error: string | null
  status: number | null
  lastRunAt: number | null
}

export interface ReliquaryEvaluationScope {
  state: Record<string, unknown>
  results: Record<string, unknown>
  queries: Record<string, ReliquaryQueryState>
  t: Record<string, string>
  locale: string
  defaultLocale: string
  $event?: unknown
  [localVar: string]: unknown
}

export function isReliquarySlot(val: unknown): val is ReliquarySlotValue {
  return typeof val === "object" && val !== null && !Array.isArray(val) && "$slot" in val
}

export function isReliquaryTranslatable(val: unknown): val is ReliquaryTranslatableValue {
  return (
    typeof val === "object" &&
    val !== null &&
    !Array.isArray(val) &&
    "$t" in val &&
    typeof (val as { $t: unknown }).$t === "object" &&
    (val as { $t: unknown }).$t !== null
  )
}

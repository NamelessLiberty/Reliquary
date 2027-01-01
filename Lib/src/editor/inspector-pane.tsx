"use client"

import * as React from "react"
import {
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ColorSelector,
  IconSelector,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SUPPORTED_LOCALES,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  IconChevronDown,
  IconCopy,
  IconDatabase,
  IconLanguage,
  IconLayoutGrid,
  IconPuzzle,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconTrash,
  IconWorld,
  cn,
} from "@NamelessLiberty/hephaestus"
import {
  collectInlineTranslations,
  createNodeId,
  getManifestEntry,
  getNodeByPath,
} from "../engine/ast-utils"
import { containsTemplateBinding, listSafePipes, validateExpression } from "../engine/expression-ast"
import {
  extractObjectPaths,
  fetchAppOpenApiEndpoints,
  fetchDiscoveredApps,
  type DiscoveredAppSummary,
  type DiscoveredOpenApiEndpoint,
} from "../engine/openapi-discovery"
import { executeReliquaryQuery } from "../engine/query-runner"
import { isReadOnlyMethod, validateApiQueryPolicy } from "../engine/security"
import {
  isReliquaryTranslatable,
  type NodePath,
  type ReliquaryActionStep,
  type ReliquaryApiQuery,
  type ReliquaryHttpMethod,
  type ReliquaryNode,
  type ReliquaryQueryTrigger,
  type ReliquarySchema,
  type ReliquaryStateVar,
  type ReliquaryStateVarType,
} from "../engine/types"
import type { GeneratedComponentEntry, GeneratedPropSchema } from "../registry/generated-manifest"
import {
  getAvailableSourceApps,
  getComponentManifest,
  type ReliquaryProviderRegistration,
} from "../registry/registry-runtime"
import { ActionBuilder } from "./action-builder"
import { ReliquaryExpressionInput, type ReliquaryExpressionScopeData } from "./expression-input"

export interface InspectorPaneProps {
  schema: ReliquarySchema
  selectedPath: NodePath | null
  activeTab: string
  activeLocale: string
  apiBaseUrl?: string
  runtimeState: Record<string, unknown>
  runtimeResults: Record<string, unknown>
  providerRegistry?: ReliquaryProviderRegistration[]
  onActiveTabChange: (tab: string) => void
  onSelectPath: (path: NodePath) => void
  onAddComponent: (type: string, targetPath?: NodePath) => void
  onUpdateNode: (path: NodePath, updater: (prev: ReliquaryNode) => ReliquaryNode) => void
  onUpdateSchema: (updater: (prev: ReliquarySchema) => ReliquarySchema) => void
  onLocaleChange: (locale: string) => void
}

function pathsEqual(a: NodePath | null, b: NodePath): boolean {
  if (!a || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function formatJsonCompact(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value ?? "")
  }
}

export function InspectorPane({
  schema,
  selectedPath,
  activeTab,
  activeLocale,
  apiBaseUrl = "/elysia",
  runtimeState,
  runtimeResults,
  providerRegistry = [],
  onActiveTabChange,
  onSelectPath,
  onAddComponent,
  onUpdateNode,
  onUpdateSchema,
  onLocaleChange,
}: InspectorPaneProps) {
  const selectedNode = React.useMemo(
    () => (selectedPath ? getNodeByPath(schema.root, selectedPath) : null),
    [schema.root, selectedPath],
  )
  const selectedMeta = React.useMemo(
    () => (selectedNode ? getManifestEntry(selectedNode.type) : undefined),
    [selectedNode],
  )

  return (
    <aside className="flex h-full min-h-0 w-full flex-col overflow-hidden border-s border-border bg-background/95 backdrop-blur-xl">
      <Tabs value={activeTab} onValueChange={onActiveTabChange} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="px-2 pt-2 pb-1 shrink-0 border-b border-border overflow-x-auto">
          <TabsList className="w-full grid grid-cols-6 h-8">
            <Tooltip>
              <TooltipTrigger className="w-full">
                <TabsTrigger value="tree" className="w-full px-1 text-[11px]" aria-label="Tree and Add">
                  <IconLayoutGrid className="size-3.5" aria-hidden="true" />
                </TabsTrigger>
              </TooltipTrigger>
              <TooltipContent>Tree &amp; Add Components</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger className="w-full">
                <TabsTrigger value="props" className="w-full px-1 text-[11px]" aria-label="Props">
                  Props
                </TabsTrigger>
              </TooltipTrigger>
              <TooltipContent>Component Props &amp; Events</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger className="w-full">
                <TabsTrigger value="state" className="w-full px-1 text-[11px]" aria-label="State">
                  <IconDatabase className="size-3.5" aria-hidden="true" />
                </TabsTrigger>
              </TooltipTrigger>
              <TooltipContent>Page State Variables</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger className="w-full">
                <TabsTrigger value="api" className="w-full px-1 text-[11px]" aria-label="APIs">
                  <IconWorld className="size-3.5" aria-hidden="true" />
                </TabsTrigger>
              </TooltipTrigger>
              <TooltipContent>Elysia API Queries</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger className="w-full">
                <TabsTrigger value="i18n" className="w-full px-1 text-[11px]" aria-label="Translations">
                  <IconLanguage className="size-3.5" aria-hidden="true" />
                </TabsTrigger>
              </TooltipTrigger>
              <TooltipContent>Page Translations (i18n)</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger className="w-full">
                <TabsTrigger value="config" className="w-full px-1 text-[11px]" aria-label="Page Config">
                  <IconSettings className="size-3.5" aria-hidden="true" />
                </TabsTrigger>
              </TooltipTrigger>
              <TooltipContent>Page Config &amp; Providers</TooltipContent>
            </Tooltip>
          </TabsList>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3">
          <TabsContent value="tree" className="mt-0">
            <TreeAndPaletteTab
              root={schema.root}
              selectedPath={selectedPath}
              showProviders={Boolean(schema.config?.showProviderComponents)}
              onSelectPath={onSelectPath}
              onAddComponent={onAddComponent}
            />
          </TabsContent>

          <TabsContent value="props" className="mt-0">
            {selectedNode && selectedPath ? (
              <PropsInspectorTab
                node={selectedNode}
                path={selectedPath}
                entry={selectedMeta}
                schema={schema}
                activeLocale={activeLocale}
                scopeData={{ schema, runtimeState, runtimeResults }}
                onUpdateNode={(updater) => onUpdateNode(selectedPath, updater)}
              />
            ) : (
              <p className="text-xs text-muted-foreground">Select a component on the canvas or tree to inspect its props.</p>
            )}
          </TabsContent>

          <TabsContent value="state" className="mt-0">
            <StateTab
              stateVars={schema.state ?? []}
              runtimeState={runtimeState}
              onChange={(next) => onUpdateSchema((prev) => ({ ...prev, state: next }))}
            />
          </TabsContent>

          <TabsContent value="api" className="mt-0">
            <ApiTab
              queries={schema.queries ?? []}
              apiBaseUrl={apiBaseUrl}
              runtimeState={runtimeState}
              runtimeResults={runtimeResults}
              onChange={(next) => onUpdateSchema((prev) => ({ ...prev, queries: next }))}
            />
          </TabsContent>

          <TabsContent value="i18n" className="mt-0">
            <TranslationsTab
              schema={schema}
              activeLocale={activeLocale}
              onLocaleChange={onLocaleChange}
              onUpdateSchema={onUpdateSchema}
              onUpdateNode={onUpdateNode}
            />
          </TabsContent>

          <TabsContent value="config" className="mt-0">
            <PageConfigTab
              schema={schema}
              providerRegistry={providerRegistry}
              onUpdateSchema={onUpdateSchema}
            />
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  )
}

// ---------------------------------------------------------------------------
// 1. Tree & Component Palette Tab
// ---------------------------------------------------------------------------

function TreeAndPaletteTab({
  root,
  selectedPath,
  showProviders,
  onSelectPath,
  onAddComponent,
}: {
  root: ReliquaryNode
  selectedPath: NodePath | null
  showProviders: boolean
  onSelectPath: (path: NodePath) => void
  onAddComponent: (type: string, targetPath?: NodePath) => void
}) {
  const [search, setSearch] = React.useState("")
  const [appFilter, setAppFilter] = React.useState<string>("all")

  const apps = React.useMemo(() => getAvailableSourceApps(), [])
  const manifest = React.useMemo(() => getComponentManifest(), [])

  const filteredComponents = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return manifest
      .filter((entry) => {
        if (!showProviders && entry.isProvider) return false
        if (appFilter !== "all" && entry.sourceApp !== appFilter) return false
        if (!q) return true
        return (
          entry.name.toLowerCase().includes(q) ||
          entry.label.toLowerCase().includes(q) ||
          entry.sourceApp.toLowerCase().includes(q) ||
          entry.category.toLowerCase().includes(q)
        )
      })
      .slice(0, 80)
  }, [appFilter, manifest, search, showProviders])

  const renderTree = (node: ReliquaryNode, path: NodePath, depth = 0): React.ReactNode => {
    const active = pathsEqual(selectedPath, path)
    return (
      <div key={node.id || path.join(".")}>
        <button
          type="button"
          onClick={() => onSelectPath(path)}
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className={cn(
            "gap-1.5 py-1.5 pe-2 flex w-full cursor-pointer items-center rounded-lg text-start text-xs transition-colors",
            active ? "bg-primary/15 text-primary font-medium" : "hover:bg-accent/50 text-foreground",
          )}
        >
          <span className="truncate">{node.label || node.type}</span>
          {node.$if && <Badge variant="outline" size="s" className="text-[9px] px-1 py-0">$if</Badge>}
          {node.$each && <Badge variant="outline" size="s" className="text-[9px] px-1 py-0">$each</Badge>}
        </button>
        {node.children?.map((child, idx) =>
          typeof child === "object" && child !== null && "type" in child
            ? renderTree(child as ReliquaryNode, [...path, idx], depth + 1)
            : null,
        )}
      </div>
    )
  }

  return (
    <div className="gap-4 flex flex-col">
      <div className="gap-1.5 flex flex-col">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Page Tree
        </div>
        <div className="max-h-52 overflow-y-auto rounded-xl border border-border bg-surface/40 p-1">
          {renderTree(root, [])}
        </div>
      </div>

      <div className="gap-2 flex flex-col">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Add Component ({manifest.length})
          </span>
        </div>

        <div className="gap-1.5 flex items-center">
          <div className="relative flex-1">
            <IconSearch className="size-3.5 left-2.5 top-1/2 -translate-y-1/2 absolute text-muted-foreground pointer-events-none" aria-hidden="true" />
            <Input
              size="s"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search components…"
              className="ps-8 text-xs"
            />
          </div>
          <Select value={appFilter} onValueChange={setAppFilter}>
            <SelectTrigger size="s" className="w-28 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Apps</SelectItem>
              {apps.map((app) => (
                <SelectItem key={app} value={app}>
                  {app}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="gap-1 flex flex-col max-h-96 overflow-y-auto">
          {filteredComponents.map((entry: GeneratedComponentEntry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => onAddComponent(entry.key, selectedPath ?? [])}
              className="gap-2 px-2.5 py-2 flex cursor-pointer items-center justify-between rounded-lg border border-border/60 bg-surface/30 text-start hover:border-primary/50 hover:bg-primary/5 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="gap-1.5 flex items-center">
                  <span className="text-xs font-medium truncate">{entry.label}</span>
                  {entry.isProvider && (
                    <Badge variant="outline" size="s" className="text-[9px] px-1 py-0">
                      Provider
                    </Badge>
                  )}
                </div>
                <div className="text-[10px] text-muted-foreground truncate font-mono">
                  {entry.sourceApp} · {entry.props.filter((p) => !p.isHtml).length} props
                </div>
              </div>
              <IconPlus className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 2. Props Inspector Tab (auto-mapped TypeScript props + {{ }} + i18n + Events)
// ---------------------------------------------------------------------------

function PropsInspectorTab({
  node,
  entry,
  schema,
  activeLocale,
  scopeData,
  onUpdateNode,
}: {
  node: ReliquaryNode
  path: NodePath
  entry: GeneratedComponentEntry | undefined
  schema: ReliquarySchema
  activeLocale: string
  scopeData: ReliquaryExpressionScopeData
  onUpdateNode: (updater: (prev: ReliquaryNode) => ReliquaryNode) => void
}) {
  const defaultLocale = schema.i18n?.defaultLocale ?? "en"
  const [showHtml, setShowHtml] = React.useState(false)

  const propsMeta = entry?.props ?? []
  const valueProps = propsMeta.filter((p) => p.kind !== "event" && !p.isHtml)
  const eventProps = propsMeta.filter((p) => p.kind === "event")
  const htmlProps = propsMeta.filter((p) => p.isHtml)

  const setProp = (name: string, value: unknown) => {
    onUpdateNode((prev) => {
      const nextProps = { ...(prev.props ?? {}) }
      if (value === undefined || value === "") {
        delete nextProps[name]
      } else {
        nextProps[name] = value
      }
      return { ...prev, props: nextProps }
    })
  }

  const setEventSteps = (eventName: string, steps: ReliquaryActionStep[]) => {
    onUpdateNode((prev) => {
      const nextEvents = { ...(prev.events ?? {}) }
      if (steps.length === 0) {
        delete nextEvents[eventName]
      } else {
        nextEvents[eventName] = steps
      }
      return { ...prev, events: nextEvents }
    })
  }

  const ifError = node.$if?.trim() ? validateExpression(node.$if) : null
  const eachError = node.$each?.source?.trim() ? validateExpression(node.$each.source) : null

  return (
    <div className="gap-4 flex flex-col">
      <div className="gap-1 flex flex-col pb-2 border-b border-border">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold truncate">{entry?.label ?? node.type}</span>
          <Badge variant="secondary" size="s" className="font-mono text-[10px]">
            {entry?.sourceApp ?? "custom"}
          </Badge>
        </div>
        <span className="text-[11px] text-muted-foreground font-mono truncate">{node.type}</span>
      </div>

      {/* Text children inline editor */}
      {(entry?.textContent || node.children?.some((c) => typeof c === "string" || typeof c === "number" || isReliquaryTranslatable(c))) && (
        <div className="gap-1.5 flex flex-col">
          <Label className="text-xs">Text Content (supports {"{{ ... }}"})</Label>
          {(node.children ?? [""]).map((child, idx) => {
            if (typeof child === "object" && child !== null && "type" in child) return null
            const isI18n = isReliquaryTranslatable(child)
            const strVal = isI18n
              ? (child.$t[activeLocale] ?? child.$t[defaultLocale] ?? "")
              : String(child)

            return (
              <div key={idx} className="gap-1.5 flex flex-col">
                <div className="gap-1 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateNode((prev) => {
                        const children = [...(prev.children ?? [])]
                        if (isI18n) {
                          children[idx] = strVal
                        } else {
                          children[idx] = { $t: { [defaultLocale]: strVal, [activeLocale]: strVal } }
                        }
                        return { ...prev, children }
                      })
                    }}
                    className={cn(
                      "px-1.5 py-0.5 rounded text-[10px] font-medium border cursor-pointer",
                      isI18n
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {isI18n ? `i18n (${activeLocale})` : "Translate"}
                  </button>
                </div>
                <ReliquaryExpressionInput
                  size="s"
                  value={strVal}
                  scopeData={scopeData}
                  onChange={(nextVal) => {
                    onUpdateNode((prev) => {
                      const children = [...(prev.children ?? [""])]
                      if (isI18n) {
                        children[idx] = {
                          ...child,
                          $t: { ...child.$t, [activeLocale]: nextVal },
                        }
                      } else {
                        children[idx] = nextVal
                      }
                      return { ...prev, children }
                    })
                  }}
                />
              </div>
            )
          })}
        </div>
      )}

      {/* Directives: $if & $each */}
      <Collapsible defaultOpen={Boolean(node.$if || node.$each)}>
        <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between py-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
          <span>Control Flow ($if / $each)</span>
          <IconChevronDown className="size-3.5" aria-hidden="true" />
        </CollapsibleTrigger>
        <CollapsibleContent className="gap-2.5 pt-2 flex flex-col">
          <div className="gap-1 flex flex-col">
            <Label className="text-[11px] font-mono">$if condition</Label>
            <ReliquaryExpressionInput
              size="s"
              pureExpression
              value={node.$if ?? ""}
              scopeData={scopeData}
              placeholder="state.showDetails && results.me.id"
              onChange={(next) => onUpdateNode((prev) => ({ ...prev, $if: next || undefined }))}
            />
            {ifError && !ifError.ok && (
              <span className="text-[10px] text-destructive">{ifError.error}</span>
            )}
          </div>
          <div className="gap-1.5 p-2 flex flex-col rounded-lg border border-border bg-surface/40">
            <Label className="text-[11px] font-mono">$each repeater</Label>
            <ReliquaryExpressionInput
              size="s"
              pureExpression
              value={node.$each?.source ?? ""}
              scopeData={scopeData}
              placeholder="results.mesh.apps"
              onChange={(next) =>
                onUpdateNode((prev) => ({
                  ...prev,
                  $each: next
                    ? { source: next, as: prev.$each?.as || "item", indexAs: prev.$each?.indexAs, keyExpr: prev.$each?.keyExpr }
                    : undefined,
                }))
              }
            />
            {eachError && !eachError.ok && (
              <span className="text-[10px] text-destructive">{eachError.error}</span>
            )}
            {node.$each?.source && (
              <div className="gap-1.5 grid grid-cols-2">
                <Input
                  size="s"
                  className="font-mono text-xs"
                  value={node.$each.as}
                  placeholder="as (item)"
                  onChange={(e) =>
                    onUpdateNode((prev) => ({
                      ...prev,
                      $each: prev.$each ? { ...prev.$each, as: e.target.value } : undefined,
                    }))
                  }
                />
                <Input
                  size="s"
                  className="font-mono text-xs"
                  value={node.$each.keyExpr ?? ""}
                  placeholder="key (item.id)"
                  onChange={(e) =>
                    onUpdateNode((prev) => ({
                      ...prev,
                      $each: prev.$each ? { ...prev.$each, keyExpr: e.target.value || undefined } : undefined,
                    }))
                  }
                />
              </div>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>

      {/* Auto-mapped component props */}
      <div className="gap-3 flex flex-col">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Component Props ({valueProps.length})
        </span>
        {valueProps.map((prop) => (
          <PropFieldControl
            key={prop.name}
            prop={prop}
            value={node.props?.[prop.name]}
            activeLocale={activeLocale}
            defaultLocale={defaultLocale}
            scopeData={scopeData}
            onChange={(next) => setProp(prop.name, next)}
          />
        ))}
      </div>

      {/* Event Actions */}
      {eventProps.length > 0 && (
        <div className="gap-2 flex flex-col">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Events &amp; Actions
          </span>
          {eventProps.map((ep) => (
            <ActionBuilder
              key={ep.name}
              eventName={ep.name}
              steps={node.events?.[ep.name] ?? []}
              stateVars={schema.state ?? []}
              queries={schema.queries ?? []}
              onChange={(steps) => setEventSteps(ep.name, steps)}
            />
          ))}
        </div>
      )}

      {/* Collapsible HTML attributes */}
      {htmlProps.length > 0 && (
        <Collapsible open={showHtml} onOpenChange={setShowHtml}>
          <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between py-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
            <span>HTML / Layout Attributes</span>
            <IconChevronDown className="size-3.5" aria-hidden="true" />
          </CollapsibleTrigger>
          <CollapsibleContent className="gap-3 pt-2 flex flex-col">
            {htmlProps.map((prop) => (
              <PropFieldControl
                key={prop.name}
                prop={prop}
                value={node.props?.[prop.name]}
                activeLocale={activeLocale}
                defaultLocale={defaultLocale}
                scopeData={scopeData}
                onChange={(next) => setProp(prop.name, next)}
              />
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

function PropFieldControl({
  prop,
  value,
  activeLocale,
  defaultLocale,
  scopeData,
  onChange,
}: {
  prop: GeneratedPropSchema
  value: unknown
  activeLocale: string
  defaultLocale: string
  scopeData: ReliquaryExpressionScopeData
  onChange: (next: unknown) => void
}) {
  const isBound = typeof value === "string" && containsTemplateBinding(value)
  const isI18n = isReliquaryTranslatable(value)
  const [mode, setMode] = React.useState<"value" | "bind" | "i18n">(
    isI18n ? "i18n" : isBound ? "bind" : "value",
  )

  React.useEffect(() => {
    if (isI18n) setMode("i18n")
    else if (isBound) setMode("bind")
  }, [isBound, isI18n])

  const canTranslate = prop.kind === "string" || prop.kind === "slot"

  return (
    <div className="gap-1 flex flex-col">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-[11px] truncate">
          {prop.label}
          {prop.required && <span className="text-destructive ms-0.5">*</span>}
        </Label>
        <div className="gap-0.5 flex items-center">
          <button
            type="button"
            onClick={() => {
              setMode("value")
              if (isI18n) onChange(value.$t[defaultLocale] ?? "")
            }}
            className={cn(
              "px-1 py-0.5 rounded text-[9px] font-medium cursor-pointer border",
              mode === "value" ? "border-primary bg-primary/15 text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            Val
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("bind")
              if (typeof value !== "string" || !containsTemplateBinding(value)) {
                onChange("{{ }}")
              }
            }}
            className={cn(
              "px-1 py-0.5 rounded text-[9px] font-mono cursor-pointer border",
              mode === "bind" ? "border-primary bg-primary/15 text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {"{{ }}"}
          </button>
          {canTranslate && (
            <button
              type="button"
              onClick={() => {
                setMode("i18n")
                if (!isI18n) {
                  const base = typeof value === "string" ? value : ""
                  onChange({ $t: { [defaultLocale]: base, [activeLocale]: base } })
                }
              }}
              className={cn(
                "px-1 py-0.5 rounded text-[9px] font-medium cursor-pointer border",
                mode === "i18n" ? "border-primary bg-primary/15 text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              i18n
            </button>
          )}
        </div>
      </div>

      {mode === "bind" ? (
        <ReliquaryExpressionInput
          size="s"
          value={typeof value === "string" ? value : ""}
          scopeData={scopeData}
          placeholder="{{ results.data.title }}"
          onChange={onChange}
        />
      ) : mode === "i18n" ? (
        <Input
          size="s"
          className="text-xs"
          value={isI18n ? (value.$t[activeLocale] ?? value.$t[defaultLocale] ?? "") : ""}
          placeholder={`Translation (${activeLocale})`}
          onChange={(e) =>
            onChange({
              $t: {
                ...(isI18n ? value.$t : {}),
                [activeLocale]: e.target.value,
              },
            })
          }
        />
      ) : prop.kind === "boolean" ? (
        <div className="pt-0.5">
          <Switch checked={Boolean(value)} onCheckedChange={(c) => onChange(Boolean(c))} />
        </div>
      ) : prop.kind === "number" ? (
        <Input
          size="s"
          type="number"
          value={value === undefined || value === null ? "" : String(value)}
          onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      ) : prop.kind === "enum" && prop.options ? (
        <Select
          value={value === undefined ? "__default__" : String(value)}
          onValueChange={(v) => {
            if (v === "__default__") {
              onChange(undefined)
              return
            }
            const matched = prop.options?.find((o) => String(o) === v)
            onChange(matched ?? v)
          }}
        >
          <SelectTrigger size="s" className="text-xs">
            <SelectValue placeholder="Default" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__default__">Default</SelectItem>
            {prop.options.map((opt) => (
              <SelectItem key={String(opt)} value={String(opt)}>
                {String(opt)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : prop.kind === "icon" ? (
        <IconSelector
          value={typeof value === "string" ? value : undefined}
          onChange={(name) => onChange(name)}
        />
      ) : prop.kind === "color" ? (
        <ColorSelector
          value={typeof value === "string" ? value : undefined}
          onChange={(color) => onChange(color)}
        />
      ) : prop.kind === "array" || prop.kind === "object" || prop.kind === "json" ? (
        <Textarea
          className="h-20 font-mono text-[11px]"
          defaultValue={value !== undefined ? formatJsonCompact(value) : ""}
          placeholder={prop.rawType}
          onBlur={(e) => {
            const raw = e.target.value.trim()
            if (!raw) {
              onChange(undefined)
              return
            }
            try {
              onChange(JSON.parse(raw))
            } catch {
              // Keep existing valid value on malformed edit
            }
          }}
        />
      ) : (
        <Input
          size="s"
          className="text-xs"
          value={typeof value === "string" ? value : value === undefined ? "" : String(value)}
          placeholder={prop.rawType}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 3. State Tab
// ---------------------------------------------------------------------------

function StateTab({
  stateVars,
  runtimeState,
  onChange,
}: {
  stateVars: ReliquaryStateVar[]
  runtimeState: Record<string, unknown>
  onChange: (next: ReliquaryStateVar[]) => void
}) {
  const addVar = () => {
    onChange([
      ...stateVars,
      { name: `var${stateVars.length + 1}`, type: "string", initialValue: "", persist: "none" },
    ])
  }

  const updateVar = (idx: number, patch: Partial<ReliquaryStateVar>) => {
    const copy = [...stateVars]
    copy[idx] = { ...copy[idx]!, ...patch }
    onChange(copy)
  }

  const removeVar = (idx: number) => {
    const copy = [...stateVars]
    copy.splice(idx, 1)
    onChange(copy)
  }

  return (
    <div className="gap-3 flex flex-col">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Page State
        </span>
        <Button
          type="button"
          size="xs"
          variant="outline"
          startIcon={<IconPlus className="size-3" aria-hidden="true" />}
          onClick={addVar}
        >
          Add Variable
        </Button>
      </div>

      <p className="text-[11px] text-muted-foreground">
        Reference in any prop or text via <code className="font-mono text-primary">{"{{ state.name }}"}</code>.
        Available pipes: <span className="font-mono">{listSafePipes().join(", ")}</span>.
      </p>

      {stateVars.map((v, idx) => (
        <div key={idx} className="gap-2 p-2.5 flex flex-col rounded-xl border border-border bg-surface/40">
          <div className="gap-1.5 flex items-center">
            <Input
              size="s"
              className="font-mono text-xs flex-1"
              value={v.name}
              onChange={(e) => updateVar(idx, { name: e.target.value.replace(/[^a-zA-Z0-9_]/g, "") })}
            />
            <Select
              value={v.type}
              onValueChange={(nextType) => {
                const t = nextType as ReliquaryStateVarType
                const init =
                  t === "number" ? 0 : t === "boolean" ? false : t === "array" ? [] : t === "object" ? {} : ""
                updateVar(idx, { type: t, initialValue: init })
              }}
            >
              <SelectTrigger size="s" className="w-24 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="string">string</SelectItem>
                <SelectItem value="number">number</SelectItem>
                <SelectItem value="boolean">boolean</SelectItem>
                <SelectItem value="array">array</SelectItem>
                <SelectItem value="object">object</SelectItem>
              </SelectContent>
            </Select>
            <Tooltip>
              <TooltipTrigger>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  iconOnly
                  onClick={() => removeVar(idx)}
                  aria-label="Remove variable"
                >
                  <IconTrash className="size-3.5 text-destructive" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Remove variable</TooltipContent>
            </Tooltip>
          </div>

          <div className="gap-2 grid grid-cols-2">
            <div className="gap-1 flex flex-col">
              <Label className="text-[10px] text-muted-foreground">Initial Value</Label>
              {v.type === "boolean" ? (
                <Switch
                  checked={Boolean(v.initialValue)}
                  onCheckedChange={(c) => updateVar(idx, { initialValue: Boolean(c) })}
                />
              ) : v.type === "number" ? (
                <Input
                  size="s"
                  type="number"
                  value={String(v.initialValue ?? 0)}
                  onChange={(e) => updateVar(idx, { initialValue: Number(e.target.value) })}
                />
              ) : (
                <Input
                  size="s"
                  className="font-mono text-xs"
                  value={typeof v.initialValue === "string" ? v.initialValue : JSON.stringify(v.initialValue ?? "")}
                  onChange={(e) => {
                    if (v.type === "string") {
                      updateVar(idx, { initialValue: e.target.value })
                    } else {
                      try {
                        updateVar(idx, { initialValue: JSON.parse(e.target.value) })
                      } catch {
                        // ignore intermediate invalid JSON
                      }
                    }
                  }}
                />
              )}
            </div>
            <div className="gap-1 flex flex-col">
              <Label className="text-[10px] text-muted-foreground">Persist</Label>
              <Select
                value={v.persist ?? "none"}
                onValueChange={(p) => updateVar(idx, { persist: p as ReliquaryStateVar["persist"] })}
              >
                <SelectTrigger size="s" className="text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="session">Session</SelectItem>
                  <SelectItem value="local">Local</SelectItem>
                  <SelectItem value="url">URL Param</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="text-[10px] text-muted-foreground font-mono truncate">
            Live: {JSON.stringify(runtimeState[v.name])}
          </div>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 4. APIs (Internal Elysia Discovery + OpenAPI Autocomplete + Test Run)
// ---------------------------------------------------------------------------

function ApiTab({
  queries,
  apiBaseUrl,
  runtimeState,
  runtimeResults,
  onChange,
}: {
  queries: ReliquaryApiQuery[]
  apiBaseUrl: string
  runtimeState: Record<string, unknown>
  runtimeResults: Record<string, unknown>
  onChange: (next: ReliquaryApiQuery[]) => void
}) {
  const [apps, setApps] = React.useState<DiscoveredAppSummary[]>([])
  const [endpointsByApp, setEndpointsByApp] = React.useState<Record<string, DiscoveredOpenApiEndpoint[]>>({})
  const [testOutput, setTestOutput] = React.useState<Record<string, { ok: boolean; status: number; data: unknown; error: string | null }>>({})
  const [copiedPath, setCopiedPath] = React.useState<string | null>(null)

  React.useEffect(() => {
    void fetchDiscoveredApps(apiBaseUrl).then(setApps)
  }, [apiBaseUrl])

  const loadSpec = React.useCallback(
    async (appId: string) => {
      if (!appId || endpointsByApp[appId]) return
      const eps = await fetchAppOpenApiEndpoints(appId, apiBaseUrl)
      setEndpointsByApp((prev) => ({ ...prev, [appId]: eps }))
    },
    [apiBaseUrl, endpointsByApp],
  )

  const addQuery = () => {
    const firstApp = apps[0]?.id ?? "eleuthia"
    onChange([
      ...queries,
      {
        id: `q${queries.length + 1}`,
        targetAppId: firstApp,
        method: "GET",
        path: "/health",
        trigger: "onLoad",
      },
    ])
    void loadSpec(firstApp)
  }

  const updateQuery = (idx: number, patch: Partial<ReliquaryApiQuery>) => {
    const copy = [...queries]
    const next = { ...copy[idx]!, ...patch }
    // Auto-enforce manual trigger when switching to mutation method
    if (patch.method && !isReadOnlyMethod(patch.method) && next.trigger !== "manual") {
      next.trigger = "manual"
    }
    copy[idx] = next
    onChange(copy)
  }

  const runTest = async (q: ReliquaryApiQuery) => {
    const res = await executeReliquaryQuery(
      q,
      { state: runtimeState, results: runtimeResults, queries: {}, t: {}, locale: "en", defaultLocale: "en" },
      isReadOnlyMethod(q.method) ? "onLoad" : "userEvent",
      { baseUrl: apiBaseUrl },
    )
    setTestOutput((prev) => ({
      ...prev,
      [q.id]: { ok: res.ok, status: res.status, data: res.data, error: res.error },
    }))
  }

  const copyBinding = async (binding: string) => {
    await navigator.clipboard?.writeText(`{{ ${binding} }}`).catch(() => {})
    setCopiedPath(binding)
    setTimeout(() => setCopiedPath(null), 1200)
  }

  return (
    <div className="gap-3 flex flex-col">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Elysia API Queries
        </span>
        <Button
          type="button"
          size="xs"
          variant="outline"
          startIcon={<IconPlus className="size-3" aria-hidden="true" />}
          onClick={addQuery}
        >
          Add Query
        </Button>
      </div>

      <p className="text-[11px] text-muted-foreground">
        Calls route internally via <code className="font-mono">/elysia</code> + <code className="font-mono">x-target-app</code>.
        On-load queries allow <code className="font-mono">GET</code>/<code className="font-mono">HEAD</code> only.
      </p>

      {queries.map((q, idx) => {
        const eps = endpointsByApp[q.targetAppId] ?? []
        const test = testOutput[q.id]
        const policyError = (() => {
          try {
            validateApiQueryPolicy(q)
            return null
          } catch (err) {
            return err instanceof Error ? err.message : "Invalid query policy"
          }
        })()
        const responseFields = extractObjectPaths(test?.data ?? runtimeResults[q.id])

        return (
          <div key={idx} className="gap-2 p-2.5 flex flex-col rounded-xl border border-border bg-surface/40">
            <div className="gap-1.5 flex items-center">
              <Input
                size="s"
                className="font-mono text-xs flex-1"
                value={q.id}
                placeholder="queryId"
                onChange={(e) => updateQuery(idx, { id: e.target.value.replace(/[^a-zA-Z0-9_]/g, "") })}
              />
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    startIcon={<IconRefresh className="size-3" aria-hidden="true" />}
                    onClick={() => void runTest(q)}
                  >
                    Test
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Run test request now</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    iconOnly
                    onClick={() => {
                      const copy = [...queries]
                      copy.splice(idx, 1)
                      onChange(copy)
                    }}
                    aria-label="Delete query"
                  >
                    <IconTrash className="size-3.5 text-destructive" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Delete query</TooltipContent>
              </Tooltip>
            </div>

            <div className="gap-1.5 grid grid-cols-2">
              <div className="gap-1 flex flex-col">
                <Label className="text-[10px] text-muted-foreground">Target App</Label>
                <Select
                  value={q.targetAppId}
                  onValueChange={(appId) => {
                    updateQuery(idx, { targetAppId: appId })
                    void loadSpec(appId)
                  }}
                >
                  <SelectTrigger size="s" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(apps.length > 0 ? apps : [{ id: q.targetAppId, name: q.targetAppId }]).map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="gap-1 flex flex-col">
                <Label className="text-[10px] text-muted-foreground">Method</Label>
                <Select
                  value={q.method}
                  onValueChange={(m) => updateQuery(idx, { method: m as ReliquaryHttpMethod })}
                >
                  <SelectTrigger size="s" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] as ReliquaryHttpMethod[]).map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {eps.length > 0 && (
              <Select
                value="__pick__"
                onValueChange={(val) => {
                  const [method, path] = val.split("::")
                  if (method && path) {
                    updateQuery(idx, { method: method as ReliquaryHttpMethod, path })
                  }
                }}
              >
                <SelectTrigger size="s" className="text-[11px]">
                  <SelectValue placeholder="Pick from OpenAPI schema…" />
                </SelectTrigger>
                <SelectContent>
                  {eps.slice(0, 60).map((ep) => (
                    <SelectItem key={`${ep.method}::${ep.path}`} value={`${ep.method}::${ep.path}`}>
                      {ep.method} {ep.path}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <div className="gap-1 flex flex-col">
              <Label className="text-[10px] text-muted-foreground">Path</Label>
              <Input
                size="s"
                className="font-mono text-xs"
                value={q.path}
                placeholder="/apps"
                onChange={(e) => updateQuery(idx, { path: e.target.value })}
              />
            </div>

            <div className="gap-1.5 grid grid-cols-2">
              <div className="gap-1 flex flex-col">
                <Label className="text-[10px] text-muted-foreground">Trigger</Label>
                <Select
                  value={q.trigger}
                  onValueChange={(tr) => updateQuery(idx, { trigger: tr as ReliquaryQueryTrigger })}
                >
                  <SelectTrigger size="s" className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="onLoad" disabled={!isReadOnlyMethod(q.method)}>
                      On Load (GET)
                    </SelectItem>
                    <SelectItem value="onDepsChange" disabled={!isReadOnlyMethod(q.method)}>
                      On Deps (GET)
                    </SelectItem>
                    <SelectItem value="manual">Manual Event</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="gap-1 flex flex-col">
                <Label className="text-[10px] text-muted-foreground">Transform AST</Label>
                <Input
                  size="s"
                  className="font-mono text-xs"
                  value={q.transformExpr ?? ""}
                  placeholder="data.items"
                  onChange={(e) => updateQuery(idx, { transformExpr: e.target.value || undefined })}
                />
              </div>
            </div>

            {policyError && (
              <p className="text-[10px] text-destructive font-medium">{policyError}</p>
            )}

            {test?.error && (
              <p className="text-[10px] text-destructive font-mono">{test.error}</p>
            )}

            {responseFields.length > 0 && (
              <div className="gap-1 flex flex-col pt-1 border-t border-border/60">
                <span className="text-[10px] text-muted-foreground">
                  Click field to copy binding:
                </span>
                <div className="gap-1 flex flex-wrap max-h-28 overflow-y-auto">
                  {responseFields.slice(0, 24).map((fp) => {
                    const binding = `results.${q.id}.${fp}`
                    return (
                      <button
                        key={fp}
                        type="button"
                        onClick={() => void copyBinding(binding)}
                        className="gap-1 px-1.5 py-0.5 inline-flex cursor-pointer items-center rounded border border-border bg-background/80 font-mono text-[10px] hover:border-primary hover:text-primary"
                      >
                        <IconCopy className="size-2.5" aria-hidden="true" />
                        <span>{copiedPath === binding ? "Copied!" : fp}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 5. Translations Tab (Page Dictionary + Inline { $t } Matrix)
// ---------------------------------------------------------------------------

function TranslationsTab({
  schema,
  activeLocale,
  onLocaleChange,
  onUpdateSchema,
  onUpdateNode,
}: {
  schema: ReliquarySchema
  activeLocale: string
  onLocaleChange: (loc: string) => void
  onUpdateSchema: (updater: (prev: ReliquarySchema) => ReliquarySchema) => void
  onUpdateNode: (path: NodePath, updater: (prev: ReliquaryNode) => ReliquaryNode) => void
}) {
  const i18n = schema.i18n ?? { defaultLocale: "en", enabledLocales: ["en"], messages: { en: {} } }
  const [newKey, setNewKey] = React.useState("")
  const [addLocale, setAddLocale] = React.useState("ja")

  const inlineRefs = React.useMemo(() => collectInlineTranslations(schema.root), [schema.root])

  const allKeys = React.useMemo(() => {
    const keys = new Set<string>()
    for (const locMap of Object.values(i18n.messages ?? {})) {
      for (const k of Object.keys(locMap)) keys.add(k)
    }
    return Array.from(keys).sort()
  }, [i18n.messages])

  const handleAddLocale = () => {
    if (!addLocale || i18n.enabledLocales.includes(addLocale)) return
    onUpdateSchema((prev) => ({
      ...prev,
      i18n: {
        ...i18n,
        enabledLocales: [...i18n.enabledLocales, addLocale],
        messages: { ...i18n.messages, [addLocale]: i18n.messages[addLocale] ?? {} },
      },
    }))
    onLocaleChange(addLocale)
  }

  const handleAddKey = () => {
    const clean = newKey.trim().replace(/[^a-zA-Z0-9_.-]/g, "")
    if (!clean) return
    onUpdateSchema((prev) => ({
      ...prev,
      i18n: {
        ...i18n,
        messages: {
          ...i18n.messages,
          [i18n.defaultLocale]: {
            ...(i18n.messages[i18n.defaultLocale] ?? {}),
            [clean]: "",
          },
        },
      },
    }))
    setNewKey("")
  }

  return (
    <div className="gap-4 flex flex-col">
      <div className="gap-2 flex flex-col">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Page Locales
        </span>
        <div className="gap-1 flex flex-wrap">
          {i18n.enabledLocales.map((loc) => (
            <button
              key={loc}
              type="button"
              onClick={() => onLocaleChange(loc)}
              className={cn(
                "px-2 py-1 rounded-lg text-xs border cursor-pointer font-mono",
                loc === activeLocale
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-surface/40 hover:border-primary/40",
              )}
            >
              {loc}
              {loc === i18n.defaultLocale ? " *" : ""}
            </button>
          ))}
        </div>
        <div className="gap-1.5 flex items-center">
          <Select value={addLocale} onValueChange={setAddLocale}>
            <SelectTrigger size="s" className="flex-1 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SUPPORTED_LOCALES.map((loc) => (
                <SelectItem key={loc} value={loc}>
                  {loc}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="button" size="s" variant="outline" onClick={handleAddLocale}>
            Add Locale
          </Button>
        </div>
      </div>

      {/* Dictionary Keys */}
      <div className="gap-2 flex flex-col">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Dictionary Keys ({`{{ t.key }}`})
        </span>
        <div className="gap-1.5 flex items-center">
          <Input
            size="s"
            className="font-mono text-xs flex-1"
            value={newKey}
            placeholder="hero.title"
            onChange={(e) => setNewKey(e.target.value)}
          />
          <Button type="button" size="s" variant="outline" onClick={handleAddKey}>
            Add Key
          </Button>
        </div>

        <div className="gap-2 flex flex-col">
          {allKeys.map((k) => {
            const val = i18n.messages[activeLocale]?.[k] ?? ""
            const fallback = i18n.messages[i18n.defaultLocale]?.[k] ?? ""
            const missing = activeLocale !== i18n.defaultLocale && !val.trim()
            return (
              <div key={k} className="gap-1 p-2 flex flex-col rounded-lg border border-border bg-surface/40">
                <div className="flex items-center justify-between gap-2">
                  <code className="text-[10px] text-primary font-mono">{`t.${k}`}</code>
                  {missing && (
                    <Badge variant="warning" size="s" className="text-[9px] px-1 py-0">
                      Missing
                    </Badge>
                  )}
                </div>
                <Input
                  size="s"
                  className="text-xs"
                  value={val}
                  placeholder={fallback || `Enter ${activeLocale} text…`}
                  onChange={(e) =>
                    onUpdateSchema((prev) => ({
                      ...prev,
                      i18n: {
                        ...i18n,
                        messages: {
                          ...i18n.messages,
                          [activeLocale]: {
                            ...(i18n.messages[activeLocale] ?? {}),
                            [k]: e.target.value,
                          },
                        },
                      },
                    }))
                  }
                />
              </div>
            )
          })}
        </div>
      </div>

      {/* Inline Translations */}
      {inlineRefs.length > 0 && (
        <div className="gap-2 flex flex-col">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Inline Component Strings ({inlineRefs.length})
          </span>
          {inlineRefs.map((ref, idx) => {
            const val = ref.value.$t[activeLocale] ?? ""
            const fallback = ref.value.$t[i18n.defaultLocale] ?? ""
            const missing = activeLocale !== i18n.defaultLocale && !val.trim()
            return (
              <div key={idx} className="gap-1 p-2 flex flex-col rounded-lg border border-border bg-surface/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono text-muted-foreground">{ref.label}</span>
                  {missing && (
                    <Badge variant="warning" size="s" className="text-[9px] px-1 py-0">
                      Missing
                    </Badge>
                  )}
                </div>
                <Input
                  size="s"
                  className="text-xs"
                  value={val}
                  placeholder={fallback || `Enter ${activeLocale} text…`}
                  onChange={(e) => {
                    const nextStr = e.target.value
                    onUpdateNode(ref.path, (prev) => {
                      if (ref.location === "prop" && ref.propName) {
                        return {
                          ...prev,
                          props: {
                            ...(prev.props ?? {}),
                            [ref.propName]: {
                              ...ref.value,
                              $t: { ...ref.value.$t, [activeLocale]: nextStr },
                            },
                          },
                        }
                      }
                      if (ref.location === "child" && ref.index !== undefined) {
                        const children = [...(prev.children ?? [])]
                        children[ref.index] = {
                          ...ref.value,
                          $t: { ...ref.value.$t, [activeLocale]: nextStr },
                        }
                        return { ...prev, children }
                      }
                      return prev
                    })
                  }}
                />
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 6. Page Config Tab (Providers, Layout, Metadata)
// ---------------------------------------------------------------------------

function PageConfigTab({
  schema,
  providerRegistry,
  onUpdateSchema,
}: {
  schema: ReliquarySchema
  providerRegistry: ReliquaryProviderRegistration[]
  onUpdateSchema: (updater: (prev: ReliquarySchema) => ReliquarySchema) => void
}) {
  const cfg = schema.config ?? {
    enabledProviders: [],
    showProviderComponents: false,
    maxWidth: "xl",
    padding: "page",
  }

  const toggleProvider = (appId: string, enabled: boolean) => {
    onUpdateSchema((prev) => {
      const current = new Set(prev.config?.enabledProviders ?? [])
      if (enabled) current.add(appId)
      else current.delete(appId)
      return {
        ...prev,
        config: {
          ...cfg,
          enabledProviders: Array.from(current),
        },
      }
    })
  }

  return (
    <div className="gap-4 flex flex-col">
      <div className="gap-2 flex flex-col">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Page Layout
        </span>
        <div className="gap-2 grid grid-cols-2">
          <div className="gap-1 flex flex-col">
            <Label className="text-[11px]">Max Width</Label>
            <Select
              value={cfg.maxWidth ?? "xl"}
              onValueChange={(v) =>
                onUpdateSchema((prev) => ({
                  ...prev,
                  config: { ...cfg, maxWidth: v as typeof cfg.maxWidth },
                }))
              }
            >
              <SelectTrigger size="s" className="text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sm">Small</SelectItem>
                <SelectItem value="md">Medium</SelectItem>
                <SelectItem value="lg">Large</SelectItem>
                <SelectItem value="xl">XL</SelectItem>
                <SelectItem value="2xl">2XL</SelectItem>
                <SelectItem value="full">Full Width</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="gap-1 flex flex-col">
            <Label className="text-[11px]">Padding</Label>
            <Select
              value={cfg.padding ?? "page"}
              onValueChange={(v) =>
                onUpdateSchema((prev) => ({
                  ...prev,
                  config: { ...cfg, padding: v as typeof cfg.padding },
                }))
              }
            >
              <SelectTrigger size="s" className="text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                <SelectItem value="s">Small</SelectItem>
                <SelectItem value="m">Medium</SelectItem>
                <SelectItem value="l">Large</SelectItem>
                <SelectItem value="page">Page</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <div className="gap-2 flex flex-col">
        <div className="gap-1.5 flex items-center">
          <IconPuzzle className="size-3.5 text-primary" aria-hidden="true" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            App Context Providers
          </span>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Enable sibling app providers when dropping context-dependent components onto this page.
        </p>

        <label className="gap-2 p-2.5 flex cursor-pointer items-center justify-between rounded-xl border border-border bg-surface/40 text-xs">
          <span>Show *Provider nodes in picker</span>
          <Switch
            checked={Boolean(cfg.showProviderComponents)}
            onCheckedChange={(checked) =>
              onUpdateSchema((prev) => ({
                ...prev,
                config: { ...cfg, showProviderComponents: Boolean(checked) },
              }))
            }
          />
        </label>

        {providerRegistry.map((prov) => {
          const enabled = cfg.enabledProviders.includes(prov.appId)
          return (
            <label
              key={prov.appId}
              className="gap-2 p-2.5 flex cursor-pointer items-center justify-between rounded-xl border border-border bg-surface/40"
            >
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium">{prov.label}</div>
                <div className="text-[10px] text-muted-foreground truncate">{prov.description}</div>
              </div>
              <Switch
                checked={enabled}
                onCheckedChange={(c) => toggleProvider(prov.appId, Boolean(c))}
              />
            </label>
          )
        })}
        {providerRegistry.length === 0 && (
          <p className="text-xs text-muted-foreground">No optional app providers registered by host.</p>
        )}
      </div>
    </div>
  )
}

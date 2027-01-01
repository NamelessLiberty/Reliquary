"use client"

import * as React from "react"
import {
  Alert,
  AlertBody,
  AlertHeader,
  useLocale,
  cn,
} from "@NamelessLiberty/hephaestus"
import {
  createNodeFromManifest,
  deleteNodeByPath,
  duplicateNodeByPath,
  getManifestEntry,
  getNodeByPath,
  insertChildNode,
  moveNodeByPath,
  updateNodeByPath,
  validateReliquarySchema,
} from "./ast-utils"
import { ReliquaryRuntimeProvider, useReliquaryRuntime } from "./runtime-store"
import { RELIQUARY_TEMPLATES } from "./templates"
import type {
  NodePath,
  ReliquaryEditSubMode,
  ReliquaryNode,
  ReliquarySchema,
  ReliquarySchemaV1,
} from "./types"
import { InlineEditToolbar } from "../editor/inline-edit-toolbar"
import { InspectorPane } from "../editor/inspector-pane"
import { JsonEditorDialog } from "../editor/json-editor-dialog"
import { ReliquaryNodeRenderer } from "../editor/node-renderer"
import { ReliquaryProviderHost } from "../registry/provider-host"
import type { ReliquaryLibLoaders, ReliquaryProviderRegistration } from "../registry/registry-runtime"

export interface ReliquaryProps {
  /** Reliquary v2 (or auto-upgraded v1) schema object or JSON string */
  schema?: ReliquarySchema | ReliquarySchemaV1 | string
  /** Optional unique key for persisting state vars */
  pageKey?: string
  /** Optional header title */
  title?: string
  /** Optional leading toolbar content (e.g. SidebarTrigger / breadcrumbs) */
  toolbarLeading?: React.ReactNode
  /** Optional trailing toolbar content (e.g. History / Share buttons) */
  toolbarTrailing?: React.ReactNode
  /** Whether to show the header bar (defaults to true) */
  showToolbar?: boolean
  /** Whether current user may enter edit mode */
  canEdit?: boolean
  /** Disables edit toggle (e.g. locked by another user) */
  editDisabled?: boolean
  editDisabledReason?: string
  /** Default sub-mode when entering Edit Mode */
  defaultEditSubMode?: ReliquaryEditSubMode
  /** API proxy base URL for internal Elysia calls */
  apiBaseUrl?: string
  /** Lazy dynamic importers for sibling @NamelessLiberty/*-lib packages */
  libLoaders?: ReliquaryLibLoaders
  /** Optional app context providers toggleable in Page Config */
  providerRegistry?: ReliquaryProviderRegistration[]
  /** Optional async guard awaited before entering edit mode (e.g. acquiring lock) */
  beforeEdit?: () => Promise<boolean> | boolean
  /** Optional periodic heartbeat invoked while editing to renew edit locks */
  onEditHeartbeat?: () => void | Promise<void>
  /** Heartbeat interval in milliseconds while editing (default: 60s) */
  editHeartbeatIntervalMs?: number
  /** Called when saving; returning false keeps edit mode open */
  onSaveSchema?: (schema: ReliquarySchema) => void | boolean | Promise<void | boolean>
  /** Called when cancelling edit mode */
  onCancelEdit?: () => void
  /** Custom navigation handler for `navigate` actions */
  onNavigate?: (href: string, external?: boolean) => void
  className?: string
}

const FALLBACK_SCHEMA: ReliquarySchema = RELIQUARY_TEMPLATES[0]!.schema

function parseSchema(raw?: ReliquarySchema | ReliquarySchemaV1 | string): {
  schema: ReliquarySchema
  error: string | null
} {
  if (!raw) return { schema: FALLBACK_SCHEMA, error: null }
  let candidate: unknown = raw
  if (typeof raw === "string") {
    try {
      candidate = JSON.parse(raw)
    } catch (err) {
      return { schema: FALLBACK_SCHEMA, error: err instanceof Error ? err.message : "Invalid JSON syntax." }
    }
  }
  const checked = validateReliquarySchema(candidate)
  if (!checked.ok) return { schema: FALLBACK_SCHEMA, error: checked.error }
  return { schema: checked.schema, error: null }
}

const MAX_WIDTH_CLASS: Record<string, string> = {
  sm: "max-w-2xl",
  md: "max-w-4xl",
  lg: "max-w-5xl",
  xl: "max-w-6xl",
  "2xl": "max-w-7xl",
  full: "max-w-none",
}

const PADDING_CLASS: Record<string, string> = {
  none: "p-0",
  s: "p-3",
  m: "p-5",
  l: "p-8",
  page: "p-4 sm:p-6 md:p-8",
}

function ReliquaryInspectorBridge(props: Omit<React.ComponentProps<typeof InspectorPane>, "runtimeState" | "runtimeResults">) {
  const runtime = useReliquaryRuntime()
  return (
    <InspectorPane
      {...props}
      runtimeState={runtime.state}
      runtimeResults={runtime.results}
    />
  )
}

export function Reliquary({
  schema: rawSchema,
  pageKey = "page",
  title,
  toolbarLeading,
  toolbarTrailing,
  showToolbar = true,
  canEdit = false,
  editDisabled = false,
  editDisabledReason,
  defaultEditSubMode = "build",
  apiBaseUrl = "/elysia",
  libLoaders,
  providerRegistry = [],
  beforeEdit,
  onEditHeartbeat,
  editHeartbeatIntervalMs = 60_000,
  onSaveSchema,
  onCancelEdit,
  onNavigate,
  className,
}: ReliquaryProps) {
  const hostLocale = (() => {
    try {
      return useLocale()
    } catch {
      return "en"
    }
  })()

  const parsed = React.useMemo(() => parseSchema(rawSchema), [rawSchema])
  const [activeSchema, setActiveSchema] = React.useState<ReliquarySchema>(parsed.schema)
  const [draftSchema, setDraftSchema] = React.useState<ReliquarySchema>(parsed.schema)
  const [past, setPast] = React.useState<ReliquarySchema[]>([])
  const [future, setFuture] = React.useState<ReliquarySchema[]>([])

  const [isEditing, setIsEditing] = React.useState(false)
  const [isAcquiringEdit, setIsAcquiringEdit] = React.useState(false)
  const [isSaving, setIsSaving] = React.useState(false)
  const [subMode, setSubMode] = React.useState<ReliquaryEditSubMode>(defaultEditSubMode)
  const [inspectorOpen, setInspectorOpen] = React.useState(true)
  const [inspectorTab, setInspectorTab] = React.useState("tree")
  const [selectedPath, setSelectedPath] = React.useState<NodePath | null>([])
  const [jsonOpen, setJsonOpen] = React.useState(false)
  const [previewLocale, setPreviewLocale] = React.useState<string | null>(null)
  const [hasMounted, setHasMounted] = React.useState(false)

  React.useEffect(() => {
    setHasMounted(true)
  }, [])

  const isEditingRef = React.useRef(isEditing)
  isEditingRef.current = isEditing

  // Periodic edit lock heartbeat while editing
  const onEditHeartbeatRef = React.useRef(onEditHeartbeat)
  onEditHeartbeatRef.current = onEditHeartbeat
  React.useEffect(() => {
    if (!isEditing || !onEditHeartbeatRef.current) return
    const intervalMs = Math.max(15_000, editHeartbeatIntervalMs)
    const timer = window.setInterval(() => {
      if (isEditingRef.current && onEditHeartbeatRef.current) {
        void onEditHeartbeatRef.current()
      }
    }, intervalMs)
    return () => window.clearInterval(timer)
  }, [editHeartbeatIntervalMs, isEditing])

  React.useEffect(() => {
    if (!isEditingRef.current) {
      setActiveSchema(parsed.schema)
      setDraftSchema(parsed.schema)
    }
  }, [parsed.schema])

  const currentSchema = isEditing ? draftSchema : activeSchema
  const availableLocales = currentSchema.i18n?.enabledLocales ?? ["en"]
  const defaultLocale = currentSchema.i18n?.defaultLocale ?? "en"
  const matchedGlobalLocale = React.useMemo(() => {
    if (availableLocales.includes(hostLocale)) return hostLocale
    const baseLang = hostLocale.split("-")[0]?.toLowerCase()
    if (baseLang) {
      const exactBase = availableLocales.find((loc) => loc.toLowerCase() === baseLang)
      if (exactBase) return exactBase
      const prefixMatch = availableLocales.find((loc) => loc.toLowerCase().startsWith(`${baseLang}-`))
      if (prefixMatch) return prefixMatch
    }
    return defaultLocale
  }, [availableLocales, defaultLocale, hostLocale])
  const effectiveLocale =
    isEditing && previewLocale && availableLocales.includes(previewLocale)
      ? previewLocale
      : matchedGlobalLocale

  const isBuildMode = isEditing && subMode === "build"
  const dirty = past.length > 0

  const commitDraft = React.useCallback((updater: (prev: ReliquarySchema) => ReliquarySchema) => {
    setDraftSchema((prev) => {
      const next = updater(prev)
      setPast((p) => [...p.slice(-49), prev])
      setFuture([])
      return next
    })
  }, [])

  const handleUndo = React.useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast
      const previous = prevPast[prevPast.length - 1]!
      setDraftSchema((cur) => {
        setFuture((f) => [cur, ...f])
        return previous
      })
      return prevPast.slice(0, -1)
    })
  }, [])

  const handleRedo = React.useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture
      const [next, ...rest] = prevFuture
      if (!next) return prevFuture
      setDraftSchema((cur) => {
        setPast((p) => [...p.slice(-49), cur])
        return next
      })
      return rest
    })
  }, [])

  React.useEffect(() => {
    if (!isEditing) return
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      if (tag === "input" || tag === "textarea" || target?.isContentEditable) return

      const key = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && key === "z") {
        e.preventDefault()
        if (e.shiftKey) handleRedo()
        else handleUndo()
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedPath && selectedPath.length > 0 && isBuildMode) {
        e.preventDefault()
        commitDraft((prev) => ({
          ...prev,
          root: deleteNodeByPath(prev.root, selectedPath),
        }))
        setSelectedPath(selectedPath.slice(0, -1))
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [commitDraft, handleRedo, handleUndo, isBuildMode, isEditing, selectedPath])

  const handleEnterEdit = async () => {
    if (beforeEdit) {
      setIsAcquiringEdit(true)
      try {
        const ok = await beforeEdit()
        if (!ok) return
      } finally {
        setIsAcquiringEdit(false)
      }
    }
    setDraftSchema(structuredClone(activeSchema))
    setPast([])
    setFuture([])
    setSelectedPath([])
    setSubMode(defaultEditSubMode)
    setInspectorOpen(true)
    setIsEditing(true)
  }

  const handleDiscard = () => {
    setIsEditing(false)
    setPreviewLocale(null)
    setPast([])
    setFuture([])
    onCancelEdit?.()
  }

  const handleSave = async () => {
    const check = validateReliquarySchema(draftSchema)
    if (!check.ok) return
    if (onSaveSchema) {
      setIsSaving(true)
      try {
        const res = await onSaveSchema(check.schema)
        if (res === false) return
      } finally {
        setIsSaving(false)
      }
    }
    setActiveSchema(check.schema)
    setDraftSchema(check.schema)
    setPreviewLocale(null)
    setPast([])
    setFuture([])
    setIsEditing(false)
  }

  const handleUpdateNode = React.useCallback(
    (path: NodePath, updater: (prev: ReliquaryNode) => ReliquaryNode) => {
      commitDraft((prev) => ({
        ...prev,
        root: updateNodeByPath(prev.root, path, updater),
      }))
    },
    [commitDraft],
  )

  const handleAddComponent = React.useCallback(
    (type: string, targetPath?: NodePath) => {
      const basePath = targetPath ?? selectedPath ?? []
      const targetNode = getNodeByPath(draftSchema.root, basePath)
      const targetMeta = targetNode ? getManifestEntry(targetNode.type) : undefined
      const canNest = targetMeta ? targetMeta.acceptsChildren : true
      const parentPath = canNest ? basePath : basePath.slice(0, -1)
      const newNode = createNodeFromManifest(type)
      commitDraft((prev) => ({
        ...prev,
        root: insertChildNode(prev.root, parentPath, newNode),
      }))
      const parent = getNodeByPath(draftSchema.root, parentPath)
      const nextIdx = parent?.children?.length ?? 0
      setSelectedPath([...parentPath, nextIdx])
      setInspectorTab("props")
    },
    [commitDraft, draftSchema.root, selectedPath],
  )

  const handleEnableProvider = React.useCallback(
    (appId: string) => {
      commitDraft((prev) => {
        const current = new Set(prev.config?.enabledProviders ?? [])
        current.add(appId)
        return {
          ...prev,
          config: {
            enabledProviders: Array.from(current),
            showProviderComponents: prev.config?.showProviderComponents ?? false,
            maxWidth: prev.config?.maxWidth ?? "xl",
            padding: prev.config?.padding ?? "page",
          },
        }
      })
    },
    [commitDraft],
  )

  const maxW = MAX_WIDTH_CLASS[currentSchema.config?.maxWidth ?? "xl"] ?? "max-w-6xl"
  const pad = PADDING_CLASS[currentSchema.config?.padding ?? "page"] ?? "p-6"

  return (
    <ReliquaryRuntimeProvider
      schema={currentSchema}
      pageKey={pageKey}
      locale={effectiveLocale}
      apiBaseUrl={apiBaseUrl}
      autoRunQueries={!isBuildMode}
      onNavigate={onNavigate}
    >
      <div className={cn("flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background", className)}>
        {showToolbar && (
          <InlineEditToolbar
            title={title}
            leadingSlot={toolbarLeading}
            trailingSlot={toolbarTrailing}
            canEdit={canEdit}
            isEditing={isEditing}
            isAcquiringEdit={isAcquiringEdit}
            isSaving={isSaving}
            editDisabled={editDisabled}
            editDisabledReason={editDisabledReason}
            subMode={subMode}
            inspectorOpen={inspectorOpen}
            dirty={dirty}
            canUndo={past.length > 0}
            canRedo={future.length > 0}
            activeLocale={effectiveLocale}
            availableLocales={availableLocales}
            onToggleEdit={(checked) => {
              if (checked) void handleEnterEdit()
              else handleDiscard()
            }}
            onSubModeChange={setSubMode}
            onToggleInspector={() => setInspectorOpen((o) => !o)}
            onLocaleChange={(loc) => setPreviewLocale(loc)}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onOpenJson={() => setJsonOpen(true)}
            onDiscard={handleDiscard}
            onSave={() => void handleSave()}
          />
        )}

        {parsed.error && (
          <Alert priority="high" className="m-4">
            <AlertHeader>Invalid Page Schema</AlertHeader>
            <AlertBody className="font-mono text-xs">{parsed.error}</AlertBody>
          </Alert>
        )}

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main className="flex-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain">
            <div className={cn("mx-auto w-full", maxW, pad, isBuildMode && "pt-12")}>
              {!hasMounted ? (
                <div className="gap-3 py-12 flex flex-col">
                  <div className="h-8 w-48 rounded-lg bg-surface/60 animate-pulse" />
                  <div className="h-24 w-full rounded-xl bg-surface/40 animate-pulse" />
                </div>
              ) : (
              <ReliquaryProviderHost
                enabledProviders={currentSchema.config?.enabledProviders ?? []}
                providerRegistry={providerRegistry}
              >
                <ReliquaryNodeRenderer
                  node={currentSchema.root}
                  path={[]}
                  isEditing={isEditing}
                  isBuildMode={isBuildMode}
                  selectedPath={selectedPath}
                  libLoaders={libLoaders}
                  onSelectNode={(p) => {
                    setSelectedPath(p)
                    setInspectorTab("props")
                  }}
                  onMoveNode={(p, dir) => {
                    const res = moveNodeByPath(draftSchema.root, p, dir)
                    commitDraft((prev) => ({ ...prev, root: res.root }))
                    setSelectedPath(res.nextPath)
                  }}
                  onDuplicateNode={(p) => {
                    const res = duplicateNodeByPath(draftSchema.root, p)
                    commitDraft((prev) => ({ ...prev, root: res.root }))
                    setSelectedPath(res.nextPath)
                  }}
                  onDeleteNode={(p) => {
                    commitDraft((prev) => ({ ...prev, root: deleteNodeByPath(prev.root, p) }))
                    setSelectedPath(p.slice(0, -1))
                  }}
                  onAddChildRequest={(p) => {
                    setSelectedPath(p)
                    setInspectorTab("tree")
                    setInspectorOpen(true)
                  }}
                  onInlineTextCommit={(p, idx, nextText) => {
                    handleUpdateNode(p, (prev) => {
                      const children = [...(prev.children ?? [])]
                      children[idx] = nextText
                      return { ...prev, children }
                    })
                  }}
                  onEnableProvider={handleEnableProvider}
                />
              </ReliquaryProviderHost>
              )}
            </div>
          </main>

          {isEditing && inspectorOpen && (
            <div className="w-80 lg:w-96 shrink-0 h-full min-h-0 overflow-hidden overscroll-contain">
              <ReliquaryInspectorBridge
                schema={draftSchema}
                selectedPath={selectedPath}
                activeTab={inspectorTab}
                activeLocale={effectiveLocale}
                apiBaseUrl={apiBaseUrl}
                providerRegistry={providerRegistry}
                onActiveTabChange={setInspectorTab}
                onSelectPath={(p) => {
                  setSelectedPath(p)
                  setInspectorTab("props")
                }}
                onAddComponent={handleAddComponent}
                onUpdateNode={handleUpdateNode}
                onUpdateSchema={commitDraft}
                onLocaleChange={(loc) => setPreviewLocale(loc)}
              />
            </div>
          )}
        </div>

        <JsonEditorDialog
          open={jsonOpen}
          schema={draftSchema}
          onOpenChange={setJsonOpen}
          onApply={(next) => commitDraft(() => next)}
        />
      </div>
    </ReliquaryRuntimeProvider>
  )
}

"use client"

import * as React from "react"
import {
  Badge,
  Button,
  LazyIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  IconArrowDown,
  IconArrowUp,
  IconCopy,
  IconPlus,
  IconTrash,
  cn,
} from "@NamelessLiberty/hephaestus"
import {
  containsTemplateBinding,
  evaluateExpression,
  resolveBindingValue,
  resolveTemplateString,
} from "../engine/expression-ast"
import { MAX_EACH_ITEMS, sanitizeComponentProps } from "../engine/security"
import { useReliquaryRuntime } from "../engine/runtime-store"
import { resolveTranslatableText } from "../engine/ast-utils"
import {
  isReliquarySlot,
  isReliquaryTranslatable,
  type NodePath,
  type ReliquaryChild,
  type ReliquaryNode,
} from "../engine/types"
import { ReliquaryNodeErrorBoundary } from "../registry/provider-host"
import { ReliquaryExpressionInput } from "./expression-input"
import {
  loadLibModule,
  resolveSyncComponent,
  subscribeModuleLoaded,
  type ReliquaryLibLoaders,
} from "../registry/registry-runtime"

export interface ReliquaryNodeRendererProps {
  node: ReliquaryNode
  path: NodePath
  locals?: Record<string, unknown>
  isEditing: boolean
  isBuildMode: boolean
  selectedPath: NodePath | null
  libLoaders?: ReliquaryLibLoaders
  onSelectNode?: (path: NodePath) => void
  onMoveNode?: (path: NodePath, dir: "up" | "down") => void
  onDuplicateNode?: (path: NodePath) => void
  onDeleteNode?: (path: NodePath) => void
  onAddChildRequest?: (path: NodePath) => void
  onInlineTextCommit?: (path: NodePath, childIndex: number, nextText: string) => void
  onEnableProvider?: (appId: string) => void
}

function pathsEqual(a: NodePath | null, b: NodePath): boolean {
  if (!a || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function renderTextWithBindingHighlight(text: string): React.ReactNode {
  const parts = text.split(/(\{\{[\s\S]+?\}\})/g)
  if (parts.length === 1) return text
  return (
    <>
      {parts.map((part, idx) =>
        containsTemplateBinding(part) ? (
          <code
            key={idx}
            className="mx-0.5 px-1.5 py-0.5 rounded bg-current/15 text-inherit border border-current/35 font-mono text-[0.85em] whitespace-nowrap"
          >
            {part}
          </code>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        ),
      )}
    </>
  )
}

function renderBoundValue(
  raw: unknown,
  scope: Record<string, unknown>,
  isBuildMode: boolean,
  locale: string,
  defaultLocale: string,
  messages: Record<string, string>,
): unknown {
  if (isReliquaryTranslatable(raw)) {
    const resolved = resolveTranslatableText(raw, locale, defaultLocale, messages)
    if (isBuildMode && containsTemplateBinding(resolved)) return resolved
    return resolveBindingValue(resolved, scope)
  }
  if (typeof raw === "string") {
    if (isBuildMode && containsTemplateBinding(raw)) {
      return raw
    }
    return resolveBindingValue(raw, scope)
  }
  if (Array.isArray(raw)) {
    return raw.map((item) => renderBoundValue(item, scope, isBuildMode, locale, defaultLocale, messages))
  }
  if (typeof raw === "object" && raw !== null) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      out[k] = renderBoundValue(v, scope, isBuildMode, locale, defaultLocale, messages)
    }
    return out
  }
  return raw
}

function extractEventPayload(args: unknown[]): unknown {
  const first = args[0]
  if (first && typeof first === "object") {
    const ev = first as {
      target?: { value?: unknown; checked?: unknown; name?: unknown }
      checked?: unknown
      value?: unknown
    }
    if (ev.target && ("value" in ev.target || "checked" in ev.target)) {
      return {
        value: ev.target.value,
        checked: ev.target.checked,
        name: ev.target.name,
      }
    }
    return first
  }
  return { value: first }
}

export function ReliquaryNodeRenderer(props: ReliquaryNodeRendererProps) {
  const {
    node,
    path,
    locals,
    isEditing,
    isBuildMode,
    selectedPath,
    libLoaders,
    onSelectNode,
    onMoveNode,
    onDuplicateNode,
    onDeleteNode,
    onAddChildRequest,
    onInlineTextCommit,
    onEnableProvider,
  } = props

  const runtime = useReliquaryRuntime()
  const [loadTick, setLoadTick] = React.useState(0)
  const [editingChildIdx, setEditingChildIdx] = React.useState<number | null>(null)
  const [inlineDraft, setInlineDraft] = React.useState("")

  React.useEffect(() => {
    return subscribeModuleLoaded(() => setLoadTick((n) => n + 1))
  }, [])

  const scope = React.useMemo(
    () => runtime.buildScope(locals) as Record<string, unknown>,
    [locals, runtime],
  )

  const resolved = React.useMemo(
    () => resolveSyncComponent(node.type, libLoaders),
    [libLoaders, loadTick, node.type],
  )

  React.useEffect(() => {
    if (!resolved.needsLoad || !resolved.entry) return
    let active = true
    void loadLibModule(resolved.entry.sourceApp, resolved.entry.exportSubpath, libLoaders).then(() => {
      if (active) setLoadTick((n) => n + 1)
    })
    return () => {
      active = false
    }
  }, [libLoaders, resolved.entry, resolved.needsLoad])

  // $if conditional directive
  if (node.$if && node.$if.trim()) {
    const cond = Boolean(evaluateExpression(node.$if, scope))
    if (!cond && !isBuildMode) {
      return null
    }
  }

  // $each list repeater directive (evaluated live outside Build mode)
  if (node.$each && node.$each.source.trim() && !isBuildMode) {
    const sourceVal = evaluateExpression(node.$each.source, scope)
    const list = Array.isArray(sourceVal) ? sourceVal.slice(0, MAX_EACH_ITEMS) : []
    const itemVar = node.$each.as?.trim() || "item"
    const indexVar = node.$each.indexAs?.trim() || "index"
    const innerNode: ReliquaryNode = { ...node, $each: undefined, $if: undefined }

    return (
      <>
        {list.map((entry, idx) => {
          const itemLocals: Record<string, unknown> = {
            ...(locals ?? {}),
            [itemVar]: entry,
            [indexVar]: idx,
          }
          const keyVal = node.$each?.keyExpr
            ? evaluateExpression(node.$each.keyExpr, runtime.buildScope(itemLocals) as Record<string, unknown>)
            : idx
          const safeKey =
            typeof keyVal === "string" || typeof keyVal === "number" ? `${node.id}_${keyVal}` : `${node.id}_${idx}`
          return (
            <ReliquaryNodeRenderer
              key={safeKey}
              {...props}
              node={innerNode}
              locals={itemLocals}
            />
          )
        })}
      </>
    )
  }

  const Component = resolved.component
  const entry = resolved.entry
  const isSelected = isBuildMode && pathsEqual(selectedPath, path)

  const renderChild = (child: ReliquaryChild, idx: number): React.ReactNode => {
    if (typeof child === "string" || typeof child === "number") {
      const str = String(child)
      if (isBuildMode && editingChildIdx === idx) {
        return (
          <span key={idx} onClick={(e) => e.stopPropagation()} className="inline-block min-w-48 align-middle">
            <ReliquaryExpressionInput
              autoFocus
              size="s"
              value={inlineDraft}
              scopeData={{
                schema: runtime.schema,
                runtimeState: runtime.state,
                runtimeResults: runtime.results,
              }}
              onChange={setInlineDraft}
              onBlur={() => {
                onInlineTextCommit?.(path, idx, inlineDraft)
                setEditingChildIdx(null)
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  onInlineTextCommit?.(path, idx, inlineDraft)
                  setEditingChildIdx(null)
                } else if (e.key === "Escape") {
                  setEditingChildIdx(null)
                }
              }}
              className="bg-background text-foreground"
            />
          </span>
        )
      }

      if (isBuildMode) {
        return (
          <span
            key={idx}
            onDoubleClick={(e) => {
              e.stopPropagation()
              setInlineDraft(str)
              setEditingChildIdx(idx)
            }}
            className="cursor-text"
          >
            {containsTemplateBinding(str) ? renderTextWithBindingHighlight(str) : str}
          </span>
        )
      }

      if (!containsTemplateBinding(str)) return str
      return resolveTemplateString(str, scope)
    }

    if (isReliquaryTranslatable(child)) {
      const localized = resolveTranslatableText(child, runtime.locale, runtime.defaultLocale, runtime.messages)
      if (isBuildMode) {
        return (
          <span key={idx} className="gap-1 inline-flex items-center">
            {containsTemplateBinding(localized) ? renderTextWithBindingHighlight(localized) : localized}
            <Badge variant="outline" size="s" className="text-[10px] py-0 px-1 font-mono">
              i18n
            </Badge>
          </span>
        )
      }
      return containsTemplateBinding(localized) ? resolveTemplateString(localized, scope) : localized
    }

    return (
      <ReliquaryNodeRenderer
        key={child.id || idx}
        {...props}
        node={child}
        path={[...path, idx]}
      />
    )
  }

  // Build safe props with binding resolution & icon/slot handling
  const rawProps = node.props ?? {}
  const resolvedProps: Record<string, unknown> = {}

  for (const [propName, rawVal] of Object.entries(rawProps)) {
    if (isReliquarySlot(rawVal)) {
      const slotNodes = Array.isArray(rawVal.$slot) ? rawVal.$slot : [rawVal.$slot]
      resolvedProps[propName] = slotNodes.map((sn, i) => (
        <ReliquaryNodeRenderer
          key={sn.id || i}
          {...props}
          node={sn}
          path={[...path, i]}
        />
      ))
      continue
    }

    const propMeta = entry?.props.find((p) => p.name === propName)
    if (propMeta?.kind === "icon" && typeof rawVal === "string" && !containsTemplateBinding(rawVal)) {
      resolvedProps[propName] = <LazyIcon name={rawVal} className="size-4" aria-hidden="true" />
      continue
    }
    if (
      (propName === "startIcon" || propName === "endIcon" || propName === "icon") &&
      typeof rawVal === "string" &&
      rawVal.startsWith("Icon")
    ) {
      resolvedProps[propName] = <LazyIcon name={rawVal} className="size-4" aria-hidden="true" />
      continue
    }

    resolvedProps[propName] = renderBoundValue(
      rawVal,
      scope,
      isBuildMode,
      runtime.locale,
      runtime.defaultLocale,
      runtime.messages,
    )
  }

  const safeProps = sanitizeComponentProps(node.type, resolvedProps)

  // Auto-adapt components that require JS callback props when configured from pure JSON schemas
  if (node.type === "DataTable") {
    const rawData = Array.isArray(safeProps.data) ? safeProps.data : []
    const rawCols = Array.isArray(safeProps.columns) ? safeProps.columns : []
    safeProps.data = rawData
    safeProps.columns = rawCols.map((col) => {
      if (col && typeof col === "object") {
        const c = col as Record<string, unknown>
        return {
          ...c,
          label: typeof c.label === "string" && c.label ? c.label : String(c.header ?? c.key ?? "Column"),
        }
      }
      return col
    })
    const rowIdField = typeof rawProps.rowIdKey === "string" ? rawProps.rowIdKey : "id"
    safeProps.getRowId = (row: Record<string, unknown>, index: number) => {
      const candidate = row?.[rowIdField] ?? row?.id ?? row?.key ?? row?.slug ?? row?.name
      return candidate !== undefined && candidate !== null ? String(candidate) : String(index)
    }
    delete safeProps.rowIdKey
  }

  // Wire structured event actions (active in View and Edit Interact modes)
  if (!isBuildMode && node.events) {
    for (const [eventName, steps] of Object.entries(node.events)) {
      if (!Array.isArray(steps) || steps.length === 0) continue
      safeProps[eventName] = (...args: unknown[]) => {
        void runtime.executeActionSteps(steps, extractEventPayload(args), locals)
      }
    }
  }

  // Build-mode visual click interception so buttons/links select cleanly
  if (isBuildMode) {
    const existingClick = safeProps.onClick
    void existingClick
    safeProps.onClick = (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      onSelectNode?.(path)
    }
    if (node.type === "Button" && typeof safeProps.href === "string") {
      delete safeProps.href
    }
  }

  // Missing component placeholder
  if (!Component) {
    const label = resolved.needsLoad
      ? `Loading ${node.type}…`
      : entry
        ? `${node.type} (loader unavailable for ${entry.packageName})`
        : `Unknown component: ${node.type}`

    return (
      <div
        onClick={
          isBuildMode
            ? (e) => {
                e.stopPropagation()
                onSelectNode?.(path)
              }
            : undefined
        }
        className={cn(
          "px-3 py-2 rounded-lg border border-dashed text-xs text-muted-foreground",
          isSelected ? "border-primary bg-primary/10" : "border-border bg-surface/40",
        )}
      >
        {label}
      </div>
    )
  }

  // Determine whether children should be passed
  const hasChildren = Boolean(node.children && node.children.length > 0)
  const renderedChildren = hasChildren ? node.children!.map(renderChild) : undefined

  const element = (
    <ReliquaryNodeErrorBoundary
      nodeType={node.type}
      sourceApp={entry?.sourceApp}
      isEditing={isEditing}
      onEnableProvider={onEnableProvider}
    >
      <React.Suspense
        fallback={
          <div className="h-8 rounded-lg border border-dashed border-border bg-surface/40 animate-pulse" />
        }
      >
        {hasChildren ? <Component {...safeProps}>{renderedChildren}</Component> : <Component {...safeProps} />}
      </React.Suspense>
    </ReliquaryNodeErrorBoundary>
  )

  if (!isBuildMode) {
    return element
  }

  // Build-mode selection & directive chrome
  const hasDirective = Boolean(node.$if?.trim() || node.$each?.source?.trim())
  const isRoot = path.length === 0

  return (
    <div
      data-reliquary-node={node.type}
      onClick={(e) => {
        e.stopPropagation()
        onSelectNode?.(path)
      }}
      className={cn(
        "group/rq relative rounded-lg transition-shadow",
        isRoot ? "min-h-64 p-3" : "my-1",
        isSelected
          ? "mt-8 ring-2 ring-primary ring-offset-2 ring-offset-background"
          : "hover:ring-1 hover:ring-primary/45",
        hasDirective && "outline outline-1 outline-dashed outline-primary/40",
      )}
    >
      {(isSelected || hasDirective) && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "gap-1 px-2 py-0.5 bottom-full left-0 mb-1.5 z-30 absolute flex items-center whitespace-nowrap rounded-md border text-[11px] font-medium shadow-md",
            isSelected
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-background/95 text-muted-foreground",
          )}
        >
          <span>{node.type}</span>
          {node.$if?.trim() && (
            <span className="px-1 rounded bg-background/20 font-mono">$if</span>
          )}
          {node.$each?.source?.trim() && (
            <span className="px-1 rounded bg-background/20 font-mono">$each</span>
          )}
          {isSelected && (
            <div className="gap-0.5 ms-1 flex items-center">
              {!isRoot && (
                <>
                  <Tooltip>
                    <TooltipTrigger>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        iconOnly
                        className="size-4 p-0 text-primary-foreground hover:bg-primary-foreground/20"
                        onClick={() => onMoveNode?.(path, "up")}
                        aria-label="Move up"
                      >
                        <IconArrowUp className="size-3" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Move up</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        iconOnly
                        className="size-4 p-0 text-primary-foreground hover:bg-primary-foreground/20"
                        onClick={() => onMoveNode?.(path, "down")}
                        aria-label="Move down"
                      >
                        <IconArrowDown className="size-3" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Move down</TooltipContent>
                  </Tooltip>
                </>
              )}
              {(entry?.acceptsChildren ?? true) && (
                <Tooltip>
                  <TooltipTrigger>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      iconOnly
                      className="size-4 p-0 text-primary-foreground hover:bg-primary-foreground/20"
                      onClick={() => onAddChildRequest?.(path)}
                      aria-label="Add child component"
                    >
                      <IconPlus className="size-3" aria-hidden="true" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Add child</TooltipContent>
                </Tooltip>
              )}
              {!isRoot && (
                <>
                  <Tooltip>
                    <TooltipTrigger>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        iconOnly
                        className="size-4 p-0 text-primary-foreground hover:bg-primary-foreground/20"
                        onClick={() => onDuplicateNode?.(path)}
                        aria-label="Duplicate component"
                      >
                        <IconCopy className="size-3" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Duplicate</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        iconOnly
                        className="size-4 p-0 text-primary-foreground hover:bg-destructive"
                        onClick={() => onDeleteNode?.(path)}
                        aria-label="Delete component"
                      >
                        <IconTrash className="size-3" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Delete</TooltipContent>
                  </Tooltip>
                </>
              )}
            </div>
          )}
        </div>
      )}
      {element}
    </div>
  )
}

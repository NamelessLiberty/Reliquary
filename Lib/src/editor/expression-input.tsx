"use client"

import * as React from "react"
import { Input, cn } from "@NamelessLiberty/hephaestus"
import { listSafePipes } from "../engine/expression-ast"
import { isPlainObject } from "../engine/security"
import type { ReliquarySchema } from "../engine/types"

export interface AutocompleteSuggestion {
  label: string
  insertText: string
  detail?: string
}

export interface ReliquaryExpressionScopeData {
  schema: ReliquarySchema
  runtimeState: Record<string, unknown>
  runtimeResults: Record<string, unknown>
  extraVars?: string[]
}

function getNestedKeys(obj: unknown, pathParts: string[]): AutocompleteSuggestion[] {
  let current: unknown = obj
  for (const part of pathParts) {
    if (current === null || current === undefined) return []
    const cleanPart = part.replace(/\[\d+\]$/, "")
    if (cleanPart && isPlainObject(current) && Object.hasOwn(current, cleanPart)) {
      current = current[cleanPart]
    } else if (cleanPart && Array.isArray(current)) {
      current = current[0]
    }
    if (/\[\d+\]$/.test(part) && Array.isArray(current)) {
      current = current[0]
    }
  }
  if (Array.isArray(current)) {
    const first = current[0]
    const items: AutocompleteSuggestion[] = [
      { label: "length", insertText: "length", detail: "number" },
    ]
    if (isPlainObject(first)) {
      items.push({ label: "[0]", insertText: "[0]", detail: "first item" })
    }
    return items
  }
  if (isPlainObject(current)) {
    return Object.keys(current)
      .slice(0, 40)
      .map((k) => {
        const val = current[k]
        const detail = Array.isArray(val) ? `array(${val.length})` : val === null ? "null" : typeof val
        return { label: k, insertText: k, detail }
      })
  }
  return []
}

function computeSuggestions(
  textBeforeCursor: string,
  scopeData: ReliquaryExpressionScopeData,
): { items: AutocompleteSuggestion[]; replaceFrom: number } {
  const { schema, runtimeState, runtimeResults, extraVars = [] } = scopeData

  // Must be inside {{ ... }} OR in pure-expression mode (caller handles that by passing forceExpression=true)
  const openIdx = textBeforeCursor.lastIndexOf("{{")
  const closeIdx = textBeforeCursor.lastIndexOf("}}")
  if (openIdx === -1 || closeIdx > openIdx) {
    return { items: [], replaceFrom: textBeforeCursor.length }
  }

  const inside = textBeforeCursor.slice(openIdx + 2)

  // Pipe completion: "{{ results.title | up"
  const pipeMatch = inside.match(/\|\s*([a-zA-Z0-9_]*)$/)
  if (pipeMatch) {
    const prefix = (pipeMatch[1] ?? "").toLowerCase()
    const items = listSafePipes()
      .filter((p) => !prefix || p.toLowerCase().startsWith(prefix))
      .map((p) => ({ label: p, insertText: p, detail: "pipe" }))
    return { items, replaceFrom: textBeforeCursor.length - (pipeMatch[1]?.length ?? 0) }
  }

  // Dot completion: "{{ t." or "{{ results.mesh.ap"
  const dotMatch = inside.match(/([a-zA-Z_$][a-zA-Z0-9_$[\].]*)\.([a-zA-Z0-9_$]*)$/)
  if (dotMatch) {
    const chain = dotMatch[1]!.split(".").filter(Boolean)
    const partial = (dotMatch[2] ?? "").toLowerCase()
    const root = chain[0]!
    const rest = chain.slice(1)

    let candidates: AutocompleteSuggestion[] = []
    if (root === "t" && rest.length === 0) {
      const keys = new Set<string>()
      for (const map of Object.values(schema.i18n?.messages ?? {})) {
        for (const k of Object.keys(map)) keys.add(k)
      }
      candidates = Array.from(keys)
        .sort()
        .map((k) => ({ label: k, insertText: k, detail: "i18n key" }))
    } else if (root === "state") {
      if (rest.length === 0) {
        candidates = (schema.state ?? []).map((s) => ({
          label: s.name,
          insertText: s.name,
          detail: s.type,
        }))
      } else {
        candidates = getNestedKeys(runtimeState, rest)
      }
    } else if (root === "results") {
      if (rest.length === 0) {
        const ids = new Set<string>([
          ...(schema.queries ?? []).map((q) => q.id),
          ...Object.keys(runtimeResults),
        ])
        candidates = Array.from(ids).map((id) => ({
          label: id,
          insertText: id,
          detail: "query result",
        }))
      } else {
        candidates = getNestedKeys(runtimeResults, rest)
      }
    } else if (root === "queries") {
      if (rest.length === 0) {
        candidates = (schema.queries ?? []).map((q) => ({
          label: q.id,
          insertText: q.id,
          detail: `${q.method} ${q.path}`,
        }))
      } else if (rest.length === 1) {
        candidates = [
          { label: "data", insertText: "data", detail: "response" },
          { label: "loading", insertText: "loading", detail: "boolean" },
          { label: "error", insertText: "error", detail: "string | null" },
          { label: "status", insertText: "status", detail: "number | null" },
        ]
      }
    } else if (root === "t" && rest.length > 0) {
      const def = schema.i18n?.defaultLocale ?? "en"
      candidates = getNestedKeys(schema.i18n?.messages?.[def] ?? {}, rest)
    }

    const filtered = candidates.filter((c) => !partial || c.label.toLowerCase().startsWith(partial))
    return {
      items: filtered,
      replaceFrom: textBeforeCursor.length - (dotMatch[2]?.length ?? 0),
    }
  }

  // Root identifier completion right after "{{ " or operator
  const rootMatch = inside.match(/(?:^|[\s(,?!:&|])([a-zA-Z_$][a-zA-Z0-9_$]*)$/)
  if (rootMatch || /^\s*$/.test(inside)) {
    const partial = (rootMatch?.[1] ?? "").toLowerCase()
    const roots: AutocompleteSuggestion[] = [
      { label: "t", insertText: "t.", detail: "translations" },
      { label: "state", insertText: "state.", detail: "page state" },
      { label: "results", insertText: "results.", detail: "API results" },
      { label: "queries", insertText: "queries.", detail: "query status" },
      { label: "locale", insertText: "locale", detail: "active locale" },
      { label: "defaultLocale", insertText: "defaultLocale", detail: "default locale" },
      ...extraVars.map((v) => ({ label: v, insertText: v, detail: "loop var" })),
    ]
    const filtered = roots.filter((r) => !partial || r.label.toLowerCase().startsWith(partial))
    return {
      items: filtered,
      replaceFrom: textBeforeCursor.length - (rootMatch?.[1]?.length ?? 0),
    }
  }

  return { items: [], replaceFrom: textBeforeCursor.length }
}

export interface ReliquaryExpressionInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "size"> {
  value: string
  onChange: (nextValue: string) => void
  size?: "xs" | "s" | "m" | "l" | "xl"
  scopeData: ReliquaryExpressionScopeData
  /** When true, treats the whole input value as an AST expression (e.g. $if, $each.source) */
  pureExpression?: boolean
}

export function ReliquaryExpressionInput({
  value,
  onChange,
  size = "s",
  scopeData,
  pureExpression = false,
  className,
  onBlur,
  onFocus,
  onKeyDown,
  ...rest
}: ReliquaryExpressionInputProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [cursor, setCursor] = React.useState(value.length)
  const [open, setOpen] = React.useState(false)
  const [activeIdx, setActiveIdx] = React.useState(0)

  const prefixBeforeCursor = pureExpression
    ? `{{ ${value.slice(0, cursor)}`
    : value.slice(0, cursor)

  const { items, replaceFrom } = React.useMemo(
    () => computeSuggestions(prefixBeforeCursor, scopeData),
    [prefixBeforeCursor, scopeData],
  )

  const offsetAdjust = pureExpression ? 3 : 0
  const effectiveReplaceFrom = Math.max(0, replaceFrom - offsetAdjust)

  const showMenu = open && items.length > 0

  React.useEffect(() => {
    setActiveIdx(0)
  }, [items.length, cursor])

  const acceptSuggestion = (suggestion: AutocompleteSuggestion) => {
    const before = value.slice(0, effectiveReplaceFrom)
    const after = value.slice(cursor)
    const nextVal = `${before}${suggestion.insertText}${after}`
    const nextCursor = before.length + suggestion.insertText.length
    onChange(nextVal)
    setCursor(nextCursor)
    // Keep menu open if we just inserted a trailing dot (e.g. "t." -> immediately show keys!)
    if (!suggestion.insertText.endsWith(".")) {
      setOpen(false)
    } else {
      setOpen(true)
    }
    requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.focus()
        inputRef.current.setSelectionRange(nextCursor, nextCursor)
      }
    })
  }

  return (
    <div className="relative w-full">
      <Input
        ref={inputRef}
        size={size}
        value={value}
        className={cn("font-mono text-xs", className)}
        onFocus={(e) => {
          setCursor(e.target.selectionStart ?? value.length)
          setOpen(true)
          onFocus?.(e)
        }}
        onBlur={(e) => {
          // Delay close so mousedown on popup item fires first
          window.setTimeout(() => setOpen(false), 120)
          onBlur?.(e)
        }}
        onChange={(e) => {
          const next = e.target.value
          const nextPos = e.target.selectionStart ?? next.length
          onChange(next)
          setCursor(nextPos)
          setOpen(true)
        }}
        onClick={(e) => {
          setCursor((e.target as HTMLInputElement).selectionStart ?? value.length)
        }}
        onKeyUp={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
            setCursor((e.target as HTMLInputElement).selectionStart ?? value.length)
          }
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === " ") {
            e.preventDefault()
            setCursor((e.target as HTMLInputElement).selectionStart ?? value.length)
            setOpen(true)
            return
          }
          if (showMenu) {
            if (e.key === "ArrowDown") {
              e.preventDefault()
              setActiveIdx((i) => (i + 1) % items.length)
              return
            }
            if (e.key === "ArrowUp") {
              e.preventDefault()
              setActiveIdx((i) => (i - 1 + items.length) % items.length)
              return
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault()
              const pick = items[activeIdx] ?? items[0]
              if (pick) acceptSuggestion(pick)
              return
            }
            if (e.key === "Escape") {
              e.preventDefault()
              e.stopPropagation()
              setOpen(false)
              return
            }
          }
          onKeyDown?.(e)
        }}
        {...rest}
      />

      {showMenu && (
        <ul
          role="listbox"
          className="mt-1 p-1 max-h-52 w-full min-w-44 overflow-y-auto overscroll-contain z-50 absolute left-0 top-full rounded-xl border border-border bg-background/95 shadow-lg backdrop-blur-xl"
        >
          {items.map((item, idx) => (
            <li key={item.label} role="option" aria-selected={idx === activeIdx}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault()
                  acceptSuggestion(item)
                }}
                className={cn(
                  "gap-2 px-2.5 py-1.5 flex w-full cursor-pointer items-center justify-between rounded-lg text-start text-xs",
                  idx === activeIdx
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground hover:bg-accent/60",
                )}
              >
                <span className="font-mono truncate">{item.label}</span>
                {item.detail && (
                  <span
                    className={cn(
                      "text-[10px] shrink-0",
                      idx === activeIdx ? "text-primary-foreground/80" : "text-muted-foreground",
                    )}
                  >
                    {item.detail}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

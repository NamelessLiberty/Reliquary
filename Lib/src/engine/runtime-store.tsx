"use client"

import * as React from "react"
import { useAlertBus } from "@NamelessLiberty/hephaestus"
import { evaluateExpression, resolveTemplateString } from "./expression-ast"
import { executeReliquaryQuery } from "./query-runner"
import { MAX_ACTION_STEPS, isForbiddenKey, isReadOnlyMethod, isSafeHttpUrl } from "./security"
import { resolveTranslatableText } from "./ast-utils"
import type {
  ReliquaryActionStep,
  ReliquaryApiQuery,
  ReliquaryEvaluationScope,
  ReliquaryQueryState,
  ReliquarySchema,
  ReliquaryStateVar,
} from "./types"

export interface ReliquaryRuntimeContextValue {
  schema: ReliquarySchema
  state: Record<string, unknown>
  results: Record<string, unknown>
  queries: Record<string, ReliquaryQueryState>
  locale: string
  defaultLocale: string
  messages: Record<string, string>
  buildScope: (locals?: Record<string, unknown>) => ReliquaryEvaluationScope
  setStateValue: (key: string, value: unknown) => void
  toggleStateValue: (key: string) => void
  resetStateValue: (key?: string) => void
  runQuery: (
    queryId: string,
    executionContext: "onLoad" | "onDepsChange" | "userEvent",
    locals?: Record<string, unknown>,
  ) => Promise<{ ok: boolean; error: string | null; data: unknown }>
  executeActionSteps: (
    steps: ReliquaryActionStep[],
    eventPayload?: unknown,
    locals?: Record<string, unknown>,
  ) => Promise<void>
}

const ReliquaryRuntimeContext = React.createContext<ReliquaryRuntimeContextValue | null>(null)

export function useReliquaryRuntime(): ReliquaryRuntimeContextValue {
  const ctx = React.useContext(ReliquaryRuntimeContext)
  if (!ctx) {
    throw new Error("useReliquaryRuntime must be used within ReliquaryRuntimeProvider.")
  }
  return ctx
}

function readPersistedValue(spec: ReliquaryStateVar, pageKey: string): unknown {
  if (typeof window === "undefined" || !spec.persist || spec.persist === "none") {
    return structuredClone(spec.initialValue)
  }
  const storageKey = `reliquary:${pageKey}:${spec.name}`
  try {
    if (spec.persist === "url") {
      const sp = new URLSearchParams(window.location.search)
      const raw = sp.get(spec.name)
      if (raw === null) return structuredClone(spec.initialValue)
      if (spec.type === "number") return Number(raw)
      if (spec.type === "boolean") return raw === "true" || raw === "1"
      if (spec.type === "object" || spec.type === "array") return JSON.parse(raw)
      return raw
    }
    const store = spec.persist === "local" ? window.localStorage : window.sessionStorage
    const raw = store.getItem(storageKey)
    if (raw === null) return structuredClone(spec.initialValue)
    return JSON.parse(raw)
  } catch {
    return structuredClone(spec.initialValue)
  }
}

function writePersistedValue(spec: ReliquaryStateVar, pageKey: string, value: unknown): void {
  if (typeof window === "undefined" || !spec.persist || spec.persist === "none") return
  const storageKey = `reliquary:${pageKey}:${spec.name}`
  try {
    if (spec.persist === "url") {
      const url = new URL(window.location.href)
      if (value === undefined || value === null || value === "") {
        url.searchParams.delete(spec.name)
      } else {
        url.searchParams.set(
          spec.name,
          typeof value === "object" ? JSON.stringify(value) : String(value),
        )
      }
      window.history.replaceState({}, "", url.toString())
      return
    }
    const store = spec.persist === "local" ? window.localStorage : window.sessionStorage
    store.setItem(storageKey, JSON.stringify(value))
  } catch {
    // Ignore storage quota/access errors
  }
}

function buildInitialState(specs: ReliquaryStateVar[] | undefined, pageKey: string): Record<string, unknown> {
  const map: Record<string, unknown> = {}
  for (const spec of specs ?? []) {
    if (!spec.name || isForbiddenKey(spec.name)) continue
    map[spec.name] = readPersistedValue(spec, pageKey)
  }
  return map
}

function extractDepsSignature(query: ReliquaryApiQuery, scope: ReliquaryEvaluationScope): string {
  const templateParts = [
    query.path,
    JSON.stringify(query.queryParams ?? {}),
  ].join("|")
  return resolveTemplateString(templateParts, scope)
}

export interface ReliquaryRuntimeProviderProps {
  schema: ReliquarySchema
  pageKey?: string
  locale: string
  apiBaseUrl?: string
  autoRunQueries?: boolean
  onNavigate?: (href: string, external?: boolean) => void
  children: React.ReactNode
}

export function ReliquaryRuntimeProvider({
  schema,
  pageKey = "page",
  locale,
  apiBaseUrl = "/elysia",
  autoRunQueries = true,
  onNavigate,
  children,
}: ReliquaryRuntimeProviderProps) {
  const alertBus = (() => {
    try {
      return useAlertBus()
    } catch {
      return null
    }
  })()

  const stateSpecs = schema.state ?? []
  const querySpecs = schema.queries ?? []
  const defaultLocale = schema.i18n?.defaultLocale ?? "en"

  const messages = React.useMemo<Record<string, string>>(() => {
    const base = schema.i18n?.messages?.[defaultLocale] ?? {}
    const active = schema.i18n?.messages?.[locale] ?? {}
    return { ...base, ...active }
  }, [defaultLocale, locale, schema.i18n?.messages])

  const [state, setState] = React.useState<Record<string, unknown>>(() =>
    buildInitialState(stateSpecs, pageKey),
  )
  const [queries, setQueries] = React.useState<Record<string, ReliquaryQueryState>>({})

  const stateRef = React.useRef(state)
  stateRef.current = state
  const queriesRef = React.useRef(queries)
  queriesRef.current = queries

  const stateSpecSignature = React.useMemo(
    () => stateSpecs.map((s) => `${s.name}:${s.type}:${JSON.stringify(s.initialValue)}:${s.persist ?? "none"}`).join("|"),
    [stateSpecs],
  )

  React.useEffect(() => {
    setState((prev) => {
      const next: Record<string, unknown> = {}
      for (const spec of stateSpecs) {
        if (!spec.name || isForbiddenKey(spec.name)) continue
        next[spec.name] = Object.hasOwn(prev, spec.name)
          ? prev[spec.name]
          : readPersistedValue(spec, pageKey)
      }
      return next
    })
  }, [pageKey, stateSpecSignature])

  const results = React.useMemo<Record<string, unknown>>(() => {
    const out: Record<string, unknown> = {}
    for (const [id, qState] of Object.entries(queries)) {
      out[id] = qState.data
    }
    return out
  }, [queries])

  const buildScope = React.useCallback(
    (locals?: Record<string, unknown>): ReliquaryEvaluationScope => ({
      state: stateRef.current,
      results: Object.fromEntries(
        Object.entries(queriesRef.current).map(([k, v]) => [k, v.data]),
      ),
      queries: queriesRef.current,
      t: messages,
      locale,
      defaultLocale,
      ...(locals ?? {}),
    }),
    [defaultLocale, locale, messages],
  )

  const setStateValue = React.useCallback(
    (key: string, value: unknown) => {
      if (!key || isForbiddenKey(key)) return
      const spec = stateSpecs.find((s) => s.name === key)
      setState((prev) => {
        const next = { ...prev, [key]: value }
        stateRef.current = next
        return next
      })
      if (spec) writePersistedValue(spec, pageKey, value)
    },
    [pageKey, stateSpecs],
  )

  const toggleStateValue = React.useCallback(
    (key: string) => {
      if (!key || isForbiddenKey(key)) return
      const current = stateRef.current[key]
      setStateValue(key, !current)
    },
    [setStateValue],
  )

  const resetStateValue = React.useCallback(
    (key?: string) => {
      if (key) {
        const spec = stateSpecs.find((s) => s.name === key)
        if (spec) {
          setStateValue(key, structuredClone(spec.initialValue))
        }
        return
      }
      const fresh: Record<string, unknown> = {}
      for (const spec of stateSpecs) {
        if (!spec.name || isForbiddenKey(spec.name)) continue
        fresh[spec.name] = structuredClone(spec.initialValue)
        writePersistedValue(spec, pageKey, fresh[spec.name])
      }
      stateRef.current = fresh
      setState(fresh)
    },
    [pageKey, setStateValue, stateSpecs],
  )

  const runQuery = React.useCallback(
    async (
      queryId: string,
      executionContext: "onLoad" | "onDepsChange" | "userEvent",
      locals?: Record<string, unknown>,
    ): Promise<{ ok: boolean; error: string | null; data: unknown }> => {
      const q = querySpecs.find((item) => item.id === queryId)
      if (!q) {
        return { ok: false, error: `Query "${queryId}" not found.`, data: null }
      }

      if (executionContext === "userEvent" && q.requireConfirm && !isReadOnlyMethod(q.method)) {
        const confirmed =
          typeof window !== "undefined"
            ? window.confirm(`Run ${q.method} ${q.path} on ${q.targetAppId}?`)
            : false
        if (!confirmed) {
          return { ok: false, error: "Cancelled by user.", data: null }
        }
      }

      setQueries((prev) => ({
        ...prev,
        [queryId]: {
          data: prev[queryId]?.data ?? null,
          loading: true,
          error: null,
          status: prev[queryId]?.status ?? null,
          lastRunAt: prev[queryId]?.lastRunAt ?? null,
        },
      }))

      const res = await executeReliquaryQuery(q, buildScope(locals), executionContext, {
        baseUrl: apiBaseUrl,
      })

      setQueries((prev) => ({
        ...prev,
        [queryId]: {
          data: res.ok ? res.data : prev[queryId]?.data ?? null,
          loading: false,
          error: res.error,
          status: res.status,
          lastRunAt: Date.now(),
        },
      }))

      return { ok: res.ok, error: res.error, data: res.data }
    },
    [apiBaseUrl, buildScope, querySpecs],
  )

  const executeActionSteps = React.useCallback(
    async (
      steps: ReliquaryActionStep[],
      eventPayload?: unknown,
      locals?: Record<string, unknown>,
    ) => {
      let counter = 0
      const runList = async (list: ReliquaryActionStep[]) => {
        for (const step of list) {
          if (++counter > MAX_ACTION_STEPS) break
          const scope = buildScope({ ...(locals ?? {}), $event: eventPayload })
          switch (step.kind) {
            case "setState": {
              const val = evaluateExpression(step.valueExpr, scope)
              setStateValue(step.target, val)
              break
            }
            case "toggleState": {
              toggleStateValue(step.target)
              break
            }
            case "resetState": {
              resetStateValue(step.target)
              break
            }
            case "runQuery": {
              const res = await runQuery(step.queryId, "userEvent", {
                ...(locals ?? {}),
                $event: eventPayload,
              })
              if (!res.ok && step.assignErrorTo) {
                setStateValue(step.assignErrorTo, res.error ?? "Request failed")
              }
              break
            }
            case "toast": {
              const rawMsg = resolveTranslatableText(step.message, locale, defaultLocale, messages)
              const resolvedMsg = resolveTemplateString(rawMsg, scope)
              if (alertBus?.addAlert) {
                alertBus.addAlert({
                  header: resolvedMsg,
                  priority: step.priority ?? "low",
                  duration: 4000,
                })
              }
              break
            }
            case "copy": {
              const val = evaluateExpression(step.valueExpr, scope)
              if (val !== undefined && val !== null && typeof navigator !== "undefined" && navigator.clipboard) {
                await navigator.clipboard.writeText(
                  typeof val === "object" ? JSON.stringify(val) : String(val),
                ).catch(() => {})
              }
              break
            }
            case "navigate": {
              const rawHref = resolveTemplateString(step.hrefExpr, scope)
              const evalHref =
                rawHref === step.hrefExpr ? evaluateExpression(step.hrefExpr, scope) ?? rawHref : rawHref
              const href = typeof evalHref === "string" ? evalHref : ""
              if (href && isSafeHttpUrl(href)) {
                if (onNavigate) {
                  onNavigate(href, step.external)
                } else if (typeof window !== "undefined") {
                  if (step.external) {
                    window.open(href, "_blank", "noopener,noreferrer")
                  } else {
                    window.location.assign(href)
                  }
                }
              }
              break
            }
            case "if": {
              const cond = Boolean(evaluateExpression(step.conditionExpr, scope))
              if (cond) {
                await runList(step.thenSteps)
              } else if (step.elseSteps?.length) {
                await runList(step.elseSteps)
              }
              break
            }
          }
        }
      }
      await runList(steps)
    },
    [alertBus, buildScope, defaultLocale, locale, messages, onNavigate, resetStateValue, runQuery, setStateValue, toggleStateValue],
  )

  // Auto-run GET/HEAD queries configured with trigger === "onLoad"
  const loadedQueryIdsRef = React.useRef<Set<string>>(new Set())
  const queryLoadSignature = React.useMemo(
    () => querySpecs.filter((q) => q.trigger === "onLoad").map((q) => `${q.id}:${q.targetAppId}:${q.method}:${q.path}`).join("|"),
    [querySpecs],
  )

  React.useEffect(() => {
    if (!autoRunQueries) return
    const activeIds = new Set<string>()
    for (const q of querySpecs) {
      if (q.trigger !== "onLoad" || !isReadOnlyMethod(q.method)) continue
      activeIds.add(q.id)
      const sig = `${q.id}:${q.targetAppId}:${q.method}:${q.path}`
      if (!loadedQueryIdsRef.current.has(sig)) {
        loadedQueryIdsRef.current.add(sig)
        void runQuery(q.id, "onLoad")
      }
    }
    // Prune stale signatures
    for (const key of Array.from(loadedQueryIdsRef.current)) {
      const id = key.split(":", 1)[0] ?? ""
      if (!activeIds.has(id)) loadedQueryIdsRef.current.delete(key)
    }
  }, [autoRunQueries, queryLoadSignature, querySpecs, runQuery])

  // Auto-run GET/HEAD queries configured with trigger === "onDepsChange"
  const depsSigRef = React.useRef<Map<string, string>>(new Map())
  React.useEffect(() => {
    if (!autoRunQueries) return
    const scope = buildScope()
    for (const q of querySpecs) {
      if (q.trigger !== "onDepsChange" || !isReadOnlyMethod(q.method)) continue
      const sig = extractDepsSignature(q, scope)
      if (depsSigRef.current.get(q.id) !== sig) {
        depsSigRef.current.set(q.id, sig)
        void runQuery(q.id, "onDepsChange")
      }
    }
  }, [autoRunQueries, buildScope, querySpecs, state])

  const value = React.useMemo<ReliquaryRuntimeContextValue>(
    () => ({
      schema,
      state,
      results,
      queries,
      locale,
      defaultLocale,
      messages,
      buildScope,
      setStateValue,
      toggleStateValue,
      resetStateValue,
      runQuery,
      executeActionSteps,
    }),
    [schema, state, results, queries, locale, defaultLocale, messages, buildScope, setStateValue, toggleStateValue, resetStateValue, runQuery, executeActionSteps],
  )

  return (
    <ReliquaryRuntimeContext.Provider value={value}>
      {children}
    </ReliquaryRuntimeContext.Provider>
  )
}

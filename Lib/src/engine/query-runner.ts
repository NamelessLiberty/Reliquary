import { createAuthFetch } from "@NamelessLiberty/eleuthia-lib/auth-fetch"
import { evaluateExpression, resolveBindingValue, resolveTemplateString } from "./expression-ast"
import {
  ReliquarySecurityError,
  assertResolvedApiPathAllowed,
  isPlainObject,
  isReadOnlyMethod,
  validateApiQueryPolicy,
} from "./security"
import type { ReliquaryApiQuery, ReliquaryEvaluationScope } from "./types"

export interface QueryExecutionResult {
  ok: boolean
  status: number
  rawData: unknown
  data: unknown
  error: string | null
}

function interpolateBody(template: unknown, scope: Partial<ReliquaryEvaluationScope> & Record<string, unknown>): unknown {
  if (typeof template === "string") {
    return resolveBindingValue(template, scope)
  }
  if (Array.isArray(template)) {
    return template.map((item) => interpolateBody(item, scope))
  }
  if (isPlainObject(template)) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(template)) {
      out[k] = interpolateBody(v, scope)
    }
    return out
  }
  return template
}

function resolveEncodedPath(
  rawPath: string,
  scope: Partial<ReliquaryEvaluationScope> & Record<string, unknown>,
): string {
  const replaced = rawPath.replace(/\{\{([\s\S]+?)\}\}/g, (_match, expr: string) => {
    const val = evaluateExpression(expr, scope)
    if (val === null || val === undefined) return ""
    return encodeURIComponent(String(val))
  })
  return assertResolvedApiPathAllowed(replaced)
}

export async function executeReliquaryQuery(
  query: ReliquaryApiQuery,
  scope: Partial<ReliquaryEvaluationScope> & Record<string, unknown>,
  executionContext: "onLoad" | "onDepsChange" | "userEvent",
  options?: { baseUrl?: string; signal?: AbortSignal },
): Promise<QueryExecutionResult> {
  try {
    validateApiQueryPolicy(query, executionContext)
  } catch (err) {
    return {
      ok: false,
      status: 0,
      rawData: null,
      data: null,
      error: err instanceof Error ? err.message : "Blocked by security policy.",
    }
  }

  let resolvedPath: string
  try {
    resolvedPath = resolveEncodedPath(query.path, scope)
  } catch (err) {
    return {
      ok: false,
      status: 0,
      rawData: null,
      data: null,
      error: err instanceof Error ? err.message : "Invalid API path.",
    }
  }

  const baseUrl = (options?.baseUrl ?? "/elysia").replace(/\/$/, "")
  const params = new URLSearchParams()
  if (query.queryParams) {
    for (const [k, v] of Object.entries(query.queryParams)) {
      if (!k.trim()) continue
      const resolved = resolveTemplateString(String(v), scope)
      if (resolved !== "") params.set(k.trim(), resolved)
    }
  }

  const qs = params.toString()
  const url = `${baseUrl}${resolvedPath}${qs ? `?${qs}` : ""}`

  const hasBody = !isReadOnlyMethod(query.method) && query.bodyTemplate !== undefined
  const bodyPayload = hasBody ? interpolateBody(query.bodyTemplate, scope) : undefined

  try {
    const authFetch = createAuthFetch({ baseUrl })
    const res = await authFetch(url, {
      method: query.method,
      credentials: "include",
      headers: {
        "x-target-app": query.targetAppId,
        ...(hasBody ? { "content-type": "application/json" } : {}),
      },
      body: hasBody ? JSON.stringify(bodyPayload) : undefined,
      signal: options?.signal,
    })

    const contentType = res.headers.get("content-type") ?? ""
    let rawData: unknown = null
    if (query.method !== "HEAD") {
      if (contentType.includes("application/json")) {
        rawData = await res.json().catch(() => null)
      } else {
        rawData = await res.text().catch(() => null)
      }
    }

    if (!res.ok) {
      const errMsg =
        isPlainObject(rawData) && typeof rawData.error === "string"
          ? rawData.error
          : isPlainObject(rawData) && typeof rawData.message === "string"
            ? rawData.message
            : `Request failed (${res.status})`
      return {
        ok: false,
        status: res.status,
        rawData,
        data: null,
        error: errMsg,
      }
    }

    const projected =
      query.transformExpr && query.transformExpr.trim()
        ? evaluateExpression(query.transformExpr, {
            ...scope,
            data: rawData,
            response: rawData,
          })
        : rawData

    return {
      ok: true,
      status: res.status,
      rawData,
      data: projected,
      error: null,
    }
  } catch (err) {
    if (err instanceof ReliquarySecurityError) {
      return { ok: false, status: 0, rawData: null, data: null, error: err.message }
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      return { ok: false, status: 0, rawData: null, data: null, error: "Request aborted." }
    }
    return {
      ok: false,
      status: 0,
      rawData: null,
      data: null,
      error: err instanceof Error ? err.message : "Network error.",
    }
  }
}

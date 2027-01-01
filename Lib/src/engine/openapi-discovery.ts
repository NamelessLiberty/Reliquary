import type { ReliquaryHttpMethod } from "./types"

export interface DiscoveredAppSummary {
  id: string
  name: string
  description?: string
  version?: string
  gradient?: string
}

export interface DiscoveredOpenApiEndpoint {
  method: ReliquaryHttpMethod
  path: string
  summary?: string
  tags?: string[]
  queryParamNames: string[]
  bodyFieldNames: string[]
  responsePaths: string[]
}

const openApiCache = new Map<string, DiscoveredOpenApiEndpoint[]>()

export async function fetchDiscoveredApps(baseUrl = "/elysia"): Promise<DiscoveredAppSummary[]> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/apps`, {
      credentials: "include",
    })
    if (!res.ok) return []
    const data = (await res.json()) as { apps?: DiscoveredAppSummary[] }
    return Array.isArray(data.apps) ? data.apps : []
  } catch {
    return []
  }
}

function collectJsonSchemaPaths(schema: unknown, prefix = "", depth = 0, out: string[] = []): string[] {
  if (depth > 3 || out.length > 40 || typeof schema !== "object" || schema === null) return out
  const s = schema as Record<string, unknown>

  if (s.properties && typeof s.properties === "object") {
    for (const [k, v] of Object.entries(s.properties as Record<string, unknown>)) {
      const next = prefix ? `${prefix}.${k}` : k
      out.push(next)
      collectJsonSchemaPaths(v, next, depth + 1, out)
    }
  } else if (s.type === "array" && s.items) {
    const arrPath = prefix ? `${prefix}[0]` : "[0]"
    collectJsonSchemaPaths(s.items, arrPath, depth + 1, out)
  }
  return out
}

export async function fetchAppOpenApiEndpoints(
  targetAppId: string,
  baseUrl = "/elysia",
  forceRefresh = false,
): Promise<DiscoveredOpenApiEndpoint[]> {
  if (!forceRefresh && openApiCache.has(targetAppId)) {
    return openApiCache.get(targetAppId)!
  }

  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/openapi/json`, {
      headers: { "x-target-app": targetAppId },
      credentials: "include",
    })
    if (!res.ok) return []
    const spec = (await res.json()) as {
      paths?: Record<string, Record<string, Record<string, unknown>>>
    }
    const endpoints: DiscoveredOpenApiEndpoint[] = []
    const validMethods: ReliquaryHttpMethod[] = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]

    for (const [path, ops] of Object.entries(spec.paths ?? {})) {
      for (const [rawMethod, op] of Object.entries(ops ?? {})) {
        const method = rawMethod.toUpperCase() as ReliquaryHttpMethod
        if (!validMethods.includes(method) || typeof op !== "object" || op === null) continue

        const params = Array.isArray(op.parameters) ? (op.parameters as Array<Record<string, unknown>>) : []
        const queryParamNames = params
          .filter((p) => p.in === "query" && typeof p.name === "string")
          .map((p) => p.name as string)

        const reqBodySchema = (
          ((op.requestBody as Record<string, unknown> | undefined)?.content as Record<string, Record<string, unknown>> | undefined)?.[
            "application/json"
          ]?.schema as Record<string, unknown> | undefined
        )
        const bodyFieldNames = reqBodySchema?.properties
          ? Object.keys(reqBodySchema.properties as Record<string, unknown>)
          : []

        const okResponseSchema = (
          (((op.responses as Record<string, Record<string, unknown>> | undefined)?.["200"]?.content) as
            | Record<string, Record<string, unknown>>
            | undefined)?.["application/json"]?.schema
        )
        const responsePaths = collectJsonSchemaPaths(okResponseSchema)

        endpoints.push({
          method,
          path,
          summary: typeof op.summary === "string" ? op.summary : undefined,
          tags: Array.isArray(op.tags) ? (op.tags as string[]) : undefined,
          queryParamNames,
          bodyFieldNames,
          responsePaths,
        })
      }
    }

    endpoints.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))
    openApiCache.set(targetAppId, endpoints)
    return endpoints
  } catch {
    return []
  }
}

export function extractObjectPaths(value: unknown, prefix = "", depth = 0, out: string[] = []): string[] {
  if (depth > 4 || out.length > 60 || value === null || value === undefined) return out
  if (Array.isArray(value)) {
    if (prefix) out.push(prefix)
    if (value.length > 0) {
      extractObjectPaths(value[0], prefix ? `${prefix}[0]` : "[0]", depth + 1, out)
    }
    return out
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const next = prefix ? `${prefix}.${k}` : k
      out.push(next)
      extractObjectPaths(v, next, depth + 1, out)
    }
  }
  return out
}

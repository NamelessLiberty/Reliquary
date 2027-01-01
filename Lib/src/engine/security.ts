import type { ReliquaryApiQuery, ReliquaryHttpMethod } from "./types"

export class ReliquarySecurityError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = "ReliquarySecurityError"
    this.code = code
  }
}

export const MAX_EXPR_LENGTH = 2048
export const MAX_AST_NODES = 256
export const MAX_AST_DEPTH = 24
export const MAX_EACH_ITEMS = 500
export const MAX_TREE_DEPTH = 40
export const MAX_TREE_NODES = 1000
export const MAX_ACTION_STEPS = 50

export const FORBIDDEN_IDENTIFIERS = new Set([
  "__proto__",
  "prototype",
  "constructor",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "globalThis",
  "window",
  "document",
  "self",
  "top",
  "parent",
  "frames",
  "Function",
  "eval",
  "AsyncFunction",
  "GeneratorFunction",
  "Proxy",
  "Reflect",
  "process",
  "Bun",
  "require",
  "import",
  "fetch",
  "XMLHttpRequest",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "cookie",
])

export const FORBIDDEN_PROP_NAMES = new Set([
  "dangerouslySetInnerHTML",
  "__proto__",
  "prototype",
  "constructor",
  "ref",
  "key",
  "innerHTML",
  "outerHTML",
  "srcdoc",
  "srcDoc",
])

const URL_PROP_NAMES = new Set([
  "href",
  "src",
  "action",
  "formAction",
  "poster",
  "cite",
  "background",
  "xlinkHref",
])

const TARGET_APP_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

/**
 * Sensitive endpoint prefixes blocked on Reliquary API calls to prevent
 * credential theft, session manipulation, or silent vault exfiltration.
 */
const DENYLISTED_PATH_PATTERNS: readonly RegExp[] = [
  /^\/auth\/login(\/|$)/i,
  /^\/auth\/register(\/|$)/i,
  /^\/auth\/logout(\/|$)/i,
  /^\/auth\/password(\/|$)/i,
  /^\/auth\/reset(\/|$)/i,
  /^\/auth\/mfa(\/|$)/i,
  /^\/auth\/totp(\/|$)/i,
  /^\/auth\/passkeys?(\/|$)/i,
  /^\/auth\/refresh(\/|$)/i,
  /^\/auth\/sessions?(\/|$)/i,
  /^\/api-?keys?(\/|$)/i,
  /^\/tokens?(\/|$)/i,
  /^\/oauth\/token(\/|$)/i,
  /^\/ciphers(\/|$)/i,
  /^\/account(\/|$)/i,
  /^\/vaults?\/.*\/keys?(\/|$)/i,
  /^\/discovery(\/|$)/i,
  /^\/internal(\/|$)/i,
]

export function isForbiddenKey(key: string): boolean {
  return FORBIDDEN_IDENTIFIERS.has(key)
}

export function isSafeHttpUrl(rawUrl: string, allowSafeDataImage = false): boolean {
  const trimmed = rawUrl.trim()
  if (!trimmed) return true
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true
  if (trimmed.startsWith("#") || trimmed.startsWith("?")) return true

  // Reject control characters / whitespace trickery in scheme
  const schemeCandidate = trimmed.replace(/[\s\u0000-\u001F]+/g, "")
  const schemeMatch = schemeCandidate.match(/^([a-z][a-z0-9+.-]*):/i)
  if (!schemeMatch) {
    // Relative path without leading slash (e.g. "docs/intro")
    return !schemeCandidate.startsWith("//")
  }
  const scheme = schemeMatch[1]!.toLowerCase()
  if (scheme === "http" || scheme === "https" || scheme === "mailto" || scheme === "tel") {
    return true
  }
  if (allowSafeDataImage && scheme === "data") {
    return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)
  }
  return false
}

export function sanitizeUrlValue(rawUrl: unknown, allowSafeDataImage = false): string | undefined {
  if (typeof rawUrl !== "string") return undefined
  if (isSafeHttpUrl(rawUrl, allowSafeDataImage)) return rawUrl
  return undefined
}

export function sanitizeComponentProps(
  componentKey: string,
  props: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const allowDataImg = componentKey === "Image" || componentKey === "AvatarImage" || componentKey === "BannerImage"

  for (const [key, value] of Object.entries(props)) {
    if (FORBIDDEN_PROP_NAMES.has(key)) continue
    if (typeof value === "function") continue
    if (URL_PROP_NAMES.has(key) && typeof value === "string") {
      if (!isSafeHttpUrl(value, allowDataImg && key === "src")) {
        continue
      }
    }
    out[key] = value
  }
  return out
}

export function normalizeApiPath(rawPath: string): string {
  const trimmed = rawPath.trim()
  if (!trimmed) {
    throw new ReliquarySecurityError("INVALID_API_PATH", "API path cannot be empty.")
  }
  // Reject absolute external URLs or protocol-relative URLs
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//")) {
    throw new ReliquarySecurityError(
      "EXTERNAL_URL_BLOCKED",
      "Only internal NamelessLiberty Elysia paths are allowed.",
    )
  }
  // Reject backslashes & encoded traversal tricks
  const decoded = (() => {
    try {
      return decodeURIComponent(trimmed)
    } catch {
      return trimmed
    }
  })()
  if (decoded.includes("\\") || decoded.includes("\0")) {
    throw new ReliquarySecurityError("INVALID_API_PATH", "API path contains forbidden characters.")
  }

  // Strip query/hash before resolving dot-segments
  const pathOnly = decoded.split(/[?#]/, 1)[0] ?? ""
  const withSlash = pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`
  const segments: string[] = []
  for (const seg of withSlash.split("/")) {
    if (!seg || seg === ".") continue
    if (seg === "..") {
      segments.pop()
      continue
    }
    segments.push(seg)
  }
  return `/${segments.join("/")}`
}

export function isReadOnlyMethod(method: ReliquaryHttpMethod): boolean {
  return method === "GET" || method === "HEAD"
}

export function validateApiQueryPolicy(
  query: Pick<ReliquaryApiQuery, "id" | "targetAppId" | "method" | "path" | "trigger">,
  executionContext?: "onLoad" | "onDepsChange" | "userEvent",
): void {
  if (!TARGET_APP_ID_RE.test(query.targetAppId)) {
    throw new ReliquarySecurityError(
      "INVALID_TARGET_APP",
      `Invalid targetAppId "${query.targetAppId}".`,
    )
  }

  // Enforce GET/HEAD for automatic triggers
  if ((query.trigger === "onLoad" || query.trigger === "onDepsChange") && !isReadOnlyMethod(query.method)) {
    throw new ReliquarySecurityError(
      "MUTATION_ON_LOAD_BLOCKED",
      `Query "${query.id}" uses ${query.method} which is forbidden on "${query.trigger}". Set trigger to "manual" and invoke it from a user event.`,
    )
  }

  if (executionContext && executionContext !== "userEvent" && !isReadOnlyMethod(query.method)) {
    throw new ReliquarySecurityError(
      "MUTATION_REQUIRES_USER_EVENT",
      `Query "${query.id}" (${query.method}) can only run inside a user-triggered event action.`,
    )
  }

  // Strip literal template tokens temporarily for static denylist checks while checking both raw and resolved
  const candidate = query.path.replace(/\{\{[^}]*\}\}/g, "placeholder")
  const normalized = normalizeApiPath(candidate)
  if (DENYLISTED_PATH_PATTERNS.some((re) => re.test(normalized))) {
    throw new ReliquarySecurityError(
      "DENYLISTED_ENDPOINT",
      `Endpoint "${normalized}" is blocked by Reliquary security policy.`,
    )
  }
}

export function assertResolvedApiPathAllowed(resolvedPath: string): string {
  const normalized = normalizeApiPath(resolvedPath)
  if (DENYLISTED_PATH_PATTERNS.some((re) => re.test(normalized))) {
    throw new ReliquarySecurityError(
      "DENYLISTED_ENDPOINT",
      `Endpoint "${normalized}" is blocked by Reliquary security policy.`,
    )
  }
  return normalized
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

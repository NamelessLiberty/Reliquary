/**
 * Server-side defense-in-depth validation for Reliquary schemas.
 * Mirrors the client-side zero-eval AST, URL, prop, and API query security guards
 * so direct HTTP PUT/POST calls cannot persist malicious payloads.
 */

const MAX_TREE_DEPTH = 40
const MAX_TREE_NODES = 1000
const MAX_EXPR_LEN = 2048
const MAX_SCHEMA_BYTES = 2 * 1024 * 1024 // 2 MB

const FORBIDDEN_PROP_NAMES = new Set([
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

const FORBIDDEN_IDENTIFIERS = [
    "__proto__",
    "prototype",
    "constructor",
    "globalThis",
    "window",
    "document",
    "eval",
    "Function",
    "AsyncFunction",
    "GeneratorFunction",
    "Reflect",
    "Proxy",
    "process",
    "Bun",
    "require",
    "fetch",
    "XMLHttpRequest",
    "localStorage",
    "sessionStorage",
    "indexedDB",
]

const FORBIDDEN_IDENT_RE = new RegExp(`\\b(?:${FORBIDDEN_IDENTIFIERS.join("|")})\\b`)
const URL_PROP_NAMES = new Set(["href", "src", "action", "formAction", "poster", "cite", "background", "xlinkHref"])
const TARGET_APP_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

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

function isSafeUrl(raw: string): boolean {
    const trimmed = raw.trim()
    if (!trimmed) return true
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true
    if (trimmed.startsWith("#") || trimmed.startsWith("?")) return true
    const clean = trimmed.replace(/[\s\u0000-\u001F]+/g, "")
    const m = clean.match(/^([a-z][a-z0-9+.-]*):/i)
    if (!m) return !clean.startsWith("//")
    const scheme = m[1]!.toLowerCase()
    return scheme === "http" || scheme === "https" || scheme === "mailto" || scheme === "tel"
}

function normalizePath(raw: string): string | null {
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith("//")) return null
    let decoded = trimmed
    try {
        decoded = decodeURIComponent(trimmed)
    } catch {
        return null
    }
    if (decoded.includes("\\") || decoded.includes("\0")) return null
    const pathOnly = decoded.split(/[?#]/, 1)[0] ?? ""
    const withSlash = pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`
    const segs: string[] = []
    for (const seg of withSlash.split("/")) {
        if (!seg || seg === ".") continue
        if (seg === "..") {
            segs.pop()
            continue
        }
        segs.push(seg)
    }
    return `/${segs.join("/")}`
}

function checkExpressionSafe(expr: string, label: string): string | null {
    if (expr.length > MAX_EXPR_LEN) {
        return `${label}: expression exceeds ${MAX_EXPR_LEN} characters.`
    }
    if (FORBIDDEN_IDENT_RE.test(expr)) {
        return `${label}: expression contains a forbidden identifier.`
    }
    // Block function call syntax outside allowlisted pipes
    const withoutPipes = expr.replace(/\|\s*[a-zA-Z0-9_]+\s*\(/g, "|(")
    if (/[a-zA-Z_$][a-zA-Z0-9_$]*\s*\(/.test(withoutPipes)) {
        return `${label}: direct function calls are not allowed in expressions.`
    }
    return null
}

function checkTemplateBindings(str: string, label: string): string | null {
    const re = /\{\{([\s\S]+?)\}\}/g
    let m: RegExpExecArray | null
    while ((m = re.exec(str)) !== null) {
        const err = checkExpressionSafe(m[1]!.trim(), label)
        if (err) return err
    }
    return null
}

export function validateSchemaOnServer(raw: unknown): { ok: true } | { ok: false; error: string } {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return { ok: false, error: "Schema must be a JSON object." }
    }

    let serializedSize = 0
    try {
        serializedSize = JSON.stringify(raw).length
    } catch {
        return { ok: false, error: "Schema is not serializable JSON." }
    }
    if (serializedSize > MAX_SCHEMA_BYTES) {
        return { ok: false, error: "Schema exceeds maximum allowed size (2 MB)." }
    }

    const schema = raw as Record<string, unknown>
    if (schema.version !== 1 && schema.version !== 2) {
        return { ok: false, error: "Schema version must be 1 or 2." }
    }
    if (typeof schema.root !== "object" || schema.root === null || Array.isArray(schema.root)) {
        return { ok: false, error: "Schema must define a root node." }
    }

    // Validate queries
    if (Array.isArray(schema.queries)) {
        for (const qRaw of schema.queries) {
            if (typeof qRaw !== "object" || qRaw === null) {
                return { ok: false, error: "Invalid query entry." }
            }
            const q = qRaw as Record<string, unknown>
            const id = String(q.id ?? "")
            const targetAppId = String(q.targetAppId ?? "")
            const method = String(q.method ?? "").toUpperCase()
            const trigger = String(q.trigger ?? "manual")
            const path = String(q.path ?? "")

            if (!TARGET_APP_RE.test(targetAppId)) {
                return { ok: false, error: `Query "${id}": invalid targetAppId "${targetAppId}".` }
            }
            if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(method)) {
                return { ok: false, error: `Query "${id}": invalid HTTP method "${method}".` }
            }
            if ((trigger === "onLoad" || trigger === "onDepsChange") && method !== "GET" && method !== "HEAD") {
                return {
                    ok: false,
                    error: `Query "${id}": ${method} is forbidden on "${trigger}". Only GET/HEAD may run automatically.`,
                }
            }
            const candidatePath = path.replace(/\{\{[^}]*\}\}/g, "placeholder")
            const normalized = normalizePath(candidatePath)
            if (!normalized) {
                return { ok: false, error: `Query "${id}": invalid or external API path.` }
            }
            if (DENYLISTED_PATH_PATTERNS.some((re) => re.test(normalized))) {
                return { ok: false, error: `Query "${id}": endpoint "${normalized}" is blocked by security policy.` }
            }
            const exprErr = checkTemplateBindings(path, `query.${id}.path`)
            if (exprErr) return { ok: false, error: exprErr }
            if (typeof q.transformExpr === "string" && q.transformExpr.trim()) {
                const tErr = checkExpressionSafe(q.transformExpr, `query.${id}.transformExpr`)
                if (tErr) return { ok: false, error: tErr }
            }
        }
    }

    // Walk component tree
    let nodeCount = 0
    const walk = (node: unknown, depth: number): string | null => {
        if (depth > MAX_TREE_DEPTH) return `Tree exceeds max depth of ${MAX_TREE_DEPTH}.`
        nodeCount++
        if (nodeCount > MAX_TREE_NODES) return `Tree exceeds max node count of ${MAX_TREE_NODES}.`
        if (typeof node !== "object" || node === null || Array.isArray(node)) {
            return "Node must be an object."
        }
        const n = node as Record<string, unknown>
        if (typeof n.type !== "string" || !n.type.trim()) {
            return "Node is missing a valid 'type'."
        }
        if (typeof n.$if === "string" && n.$if.trim()) {
            const err = checkExpressionSafe(n.$if, `${n.type}.$if`)
            if (err) return err
        }
        if (typeof n.$each === "object" && n.$each !== null) {
            const each = n.$each as Record<string, unknown>
            if (typeof each.source === "string" && each.source.trim()) {
                const err = checkExpressionSafe(each.source, `${n.type}.$each.source`)
                if (err) return err
            }
            if (typeof each.keyExpr === "string" && each.keyExpr.trim()) {
                const err = checkExpressionSafe(each.keyExpr, `${n.type}.$each.keyExpr`)
                if (err) return err
            }
        }
        if (n.props && typeof n.props === "object" && !Array.isArray(n.props)) {
            for (const [k, v] of Object.entries(n.props as Record<string, unknown>)) {
                if (FORBIDDEN_PROP_NAMES.has(k)) {
                    return `Forbidden prop "${k}" on ${n.type}.`
                }
                if (typeof v === "string") {
                    if (URL_PROP_NAMES.has(k) && !v.includes("{{") && !isSafeUrl(v)) {
                        return `Unsafe URL in ${n.type}.${k}.`
                    }
                    const err = checkTemplateBindings(v, `${n.type}.${k}`)
                    if (err) return err
                }
            }
        }
        if (Array.isArray(n.children)) {
            for (const child of n.children) {
                if (typeof child === "string") {
                    const err = checkTemplateBindings(child, `${n.type}.children`)
                    if (err) return err
                } else if (typeof child === "object" && child !== null && "type" in child) {
                    const err = walk(child, depth + 1)
                    if (err) return err
                }
            }
        }
        return null
    }

    const treeErr = walk(schema.root, 0)
    if (treeErr) return { ok: false, error: treeErr }

    return { ok: true }
}

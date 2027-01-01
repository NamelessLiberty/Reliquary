import {
  MAX_AST_DEPTH,
  MAX_AST_NODES,
  MAX_EXPR_LENGTH,
  ReliquarySecurityError,
  isForbiddenKey,
  isPlainObject,
} from "./security"
import type { ReliquaryEvaluationScope } from "./types"

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

type TokenType =
  | "number"
  | "string"
  | "ident"
  | "punct"
  | "op"
  | "eof"

interface Token {
  type: TokenType
  value: string
  pos: number
}

const MULTI_CHAR_OPS = ["===", "!==", "==", "!=", "<=", ">=", "&&", "||", "??"]

function tokenize(input: string): Token[] {
  if (input.length > MAX_EXPR_LENGTH) {
    throw new ReliquarySecurityError(
      "EXPR_TOO_LONG",
      `Expression exceeds maximum length of ${MAX_EXPR_LENGTH} characters.`,
    )
  }

  const tokens: Token[] = []
  let i = 0

  while (i < input.length) {
    const ch = input[i]!

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++
      continue
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch
      const start = i
      i++
      let str = ""
      while (i < input.length) {
        const c = input[i]!
        if (c === "\\" && i + 1 < input.length) {
          const esc = input[i + 1]!
          if (esc === "n") str += "\n"
          else if (esc === "r") str += "\r"
          else if (esc === "t") str += "\t"
          else str += esc
          i += 2
          continue
        }
        i++
        if (c === quote) {
          tokens.push({ type: "string", value: str, pos: start })
          break
        }
        str += c
      }
      if (tokens[tokens.length - 1]?.pos !== start) {
        throw new Error(`Unterminated string literal at position ${start}.`)
      }
      continue
    }

    // Number literal
    if (/[0-9]/.test(ch)) {
      const start = i
      while (i < input.length && /[0-9]/.test(input[i]!)) i++
      if (input[i] === "." && /[0-9]/.test(input[i + 1] ?? "")) {
        i++
        while (i < input.length && /[0-9]/.test(input[i]!)) i++
      }
      tokens.push({ type: "number", value: input.slice(start, i), pos: start })
      continue
    }

    // Identifier
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i
      while (i < input.length && /[A-Za-z0-9_$]/.test(input[i]!)) i++
      const value = input.slice(start, i)
      tokens.push({ type: "ident", value, pos: start })
      continue
    }

    // Multi-char operators
    const three = input.slice(i, i + 3)
    const two = input.slice(i, i + 2)
    if (MULTI_CHAR_OPS.includes(three)) {
      tokens.push({ type: "op", value: three, pos: i })
      i += 3
      continue
    }
    if (MULTI_CHAR_OPS.includes(two)) {
      tokens.push({ type: "op", value: two, pos: i })
      i += 2
      continue
    }

    // Single-char operators & punctuation
    if ("+-*/%<>!|".includes(ch)) {
      tokens.push({ type: "op", value: ch, pos: i })
      i++
      continue
    }
    if ("()[]{}.,?:".includes(ch)) {
      tokens.push({ type: "punct", value: ch, pos: i })
      i++
      continue
    }

    throw new Error(`Unexpected character "${ch}" at position ${i}.`)
  }

  tokens.push({ type: "eof", value: "", pos: input.length })
  return tokens
}

// ---------------------------------------------------------------------------
// AST Nodes
// ---------------------------------------------------------------------------

export type AstNode =
  | { type: "literal"; value: string | number | boolean | null | undefined }
  | { type: "ident"; name: string }
  | { type: "member"; object: AstNode; property: AstNode; computed: boolean }
  | { type: "unary"; op: "!" | "-" | "+"; argument: AstNode }
  | { type: "binary"; op: string; left: AstNode; right: AstNode }
  | { type: "conditional"; test: AstNode; consequent: AstNode; alternate: AstNode }
  | { type: "pipe"; input: AstNode; name: string; args: AstNode[] }
  | { type: "array"; elements: AstNode[] }
  | { type: "object"; properties: Array<{ key: string; value: AstNode }> }

// ---------------------------------------------------------------------------
// Recursive-Descent Parser (zero eval / zero Function calls)
// ---------------------------------------------------------------------------

class ExpressionParser {
  private tokens: Token[]
  private pos = 0
  private nodeCount = 0

  constructor(tokens: Token[]) {
    this.tokens = tokens
  }

  private bumpCount() {
    this.nodeCount++
    if (this.nodeCount > MAX_AST_NODES) {
      throw new ReliquarySecurityError(
        "AST_TOO_LARGE",
        `Expression exceeds maximum node limit of ${MAX_AST_NODES}.`,
      )
    }
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: "eof", value: "", pos: -1 }
  }

  private next(): Token {
    const tok = this.peek()
    this.pos++
    return tok
  }

  private match(type: TokenType, value?: string): boolean {
    const tok = this.peek()
    if (tok.type === type && (value === undefined || tok.value === value)) {
      this.pos++
      return true
    }
    return false
  }

  private expect(type: TokenType, value?: string): Token {
    const tok = this.next()
    if (tok.type !== type || (value !== undefined && tok.value !== value)) {
      throw new Error(`Expected ${value ?? type}, got "${tok.value || tok.type}" at position ${tok.pos}.`)
    }
    return tok
  }

  parse(): AstNode {
    const expr = this.parsePipe(0)
    if (this.peek().type !== "eof") {
      throw new Error(`Unexpected token "${this.peek().value}" at position ${this.peek().pos}.`)
    }
    return expr
  }

  private parsePipe(depth: number): AstNode {
    if (depth > MAX_AST_DEPTH) {
      throw new ReliquarySecurityError("AST_TOO_DEEP", "Expression nesting exceeds allowed depth.")
    }
    let node = this.parseConditional(depth + 1)
    while (this.match("op", "|")) {
      const nameTok = this.expect("ident")
      if (isForbiddenKey(nameTok.value)) {
        throw new ReliquarySecurityError("FORBIDDEN_PIPE", `Forbidden pipe "${nameTok.value}".`)
      }
      if (!Object.hasOwn(SAFE_PIPES, nameTok.value)) {
        throw new ReliquarySecurityError(
          "UNKNOWN_PIPE",
          `Unknown or disallowed pipe "${nameTok.value}".`,
        )
      }
      const args: AstNode[] = []
      if (this.match("punct", "(")) {
        if (!this.match("punct", ")")) {
          do {
            args.push(this.parseConditional(depth + 1))
          } while (this.match("punct", ","))
          this.expect("punct", ")")
        }
      }
      this.bumpCount()
      node = { type: "pipe", input: node, name: nameTok.value, args }
    }
    return node
  }

  private parseConditional(depth: number): AstNode {
    if (depth > MAX_AST_DEPTH) {
      throw new ReliquarySecurityError("AST_TOO_DEEP", "Expression nesting exceeds allowed depth.")
    }
    const test = this.parseNullish(depth + 1)
    if (this.match("punct", "?")) {
      const consequent = this.parseConditional(depth + 1)
      this.expect("punct", ":")
      const alternate = this.parseConditional(depth + 1)
      this.bumpCount()
      return { type: "conditional", test, consequent, alternate }
    }
    return test
  }

  private parseNullish(depth: number): AstNode {
    let left = this.parseLogicalOr(depth + 1)
    while (this.match("op", "??")) {
      const right = this.parseLogicalOr(depth + 1)
      this.bumpCount()
      left = { type: "binary", op: "??", left, right }
    }
    return left
  }

  private parseLogicalOr(depth: number): AstNode {
    let left = this.parseLogicalAnd(depth + 1)
    while (this.match("op", "||")) {
      const right = this.parseLogicalAnd(depth + 1)
      this.bumpCount()
      left = { type: "binary", op: "||", left, right }
    }
    return left
  }

  private parseLogicalAnd(depth: number): AstNode {
    let left = this.parseEquality(depth + 1)
    while (this.match("op", "&&")) {
      const right = this.parseEquality(depth + 1)
      this.bumpCount()
      left = { type: "binary", op: "&&", left, right }
    }
    return left
  }

  private parseEquality(depth: number): AstNode {
    let left = this.parseComparison(depth + 1)
    while (true) {
      const tok = this.peek()
      if (tok.type === "op" && (tok.value === "===" || tok.value === "!==" || tok.value === "==" || tok.value === "!=")) {
        this.next()
        const right = this.parseComparison(depth + 1)
        this.bumpCount()
        left = { type: "binary", op: tok.value, left, right }
      } else {
        break
      }
    }
    return left
  }

  private parseComparison(depth: number): AstNode {
    let left = this.parseAdditive(depth + 1)
    while (true) {
      const tok = this.peek()
      if (tok.type === "op" && (tok.value === "<" || tok.value === "<=" || tok.value === ">" || tok.value === ">=")) {
        this.next()
        const right = this.parseAdditive(depth + 1)
        this.bumpCount()
        left = { type: "binary", op: tok.value, left, right }
      } else {
        break
      }
    }
    return left
  }

  private parseAdditive(depth: number): AstNode {
    let left = this.parseMultiplicative(depth + 1)
    while (true) {
      const tok = this.peek()
      if (tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
        this.next()
        const right = this.parseMultiplicative(depth + 1)
        this.bumpCount()
        left = { type: "binary", op: tok.value, left, right }
      } else {
        break
      }
    }
    return left
  }

  private parseMultiplicative(depth: number): AstNode {
    let left = this.parseUnary(depth + 1)
    while (true) {
      const tok = this.peek()
      if (tok.type === "op" && (tok.value === "*" || tok.value === "/" || tok.value === "%")) {
        this.next()
        const right = this.parseUnary(depth + 1)
        this.bumpCount()
        left = { type: "binary", op: tok.value, left, right }
      } else {
        break
      }
    }
    return left
  }

  private parseUnary(depth: number): AstNode {
    if (depth > MAX_AST_DEPTH) {
      throw new ReliquarySecurityError("AST_TOO_DEEP", "Expression nesting exceeds allowed depth.")
    }
    const tok = this.peek()
    if (tok.type === "op" && (tok.value === "!" || tok.value === "-" || tok.value === "+")) {
      this.next()
      const argument = this.parseUnary(depth + 1)
      this.bumpCount()
      return { type: "unary", op: tok.value, argument }
    }
    return this.parseMember(depth + 1)
  }

  private parseMember(depth: number): AstNode {
    let node = this.parsePrimary(depth + 1)
    while (true) {
      if (this.match("punct", ".")) {
        const propTok = this.expect("ident")
        if (isForbiddenKey(propTok.value)) {
          throw new ReliquarySecurityError(
            "FORBIDDEN_IDENTIFIER",
            `Access to "${propTok.value}" is forbidden.`,
          )
        }
        this.bumpCount()
        node = {
          type: "member",
          object: node,
          property: { type: "literal", value: propTok.value },
          computed: false,
        }
        continue
      }
      if (this.match("punct", "[")) {
        const propExpr = this.parseConditional(depth + 1)
        this.expect("punct", "]")
        this.bumpCount()
        node = { type: "member", object: node, property: propExpr, computed: true }
        continue
      }
      // Explicitly forbid arbitrary function invocation!
      if (this.peek().type === "punct" && this.peek().value === "(") {
        throw new ReliquarySecurityError(
          "FUNCTION_CALL_BLOCKED",
          "Direct function calls are blocked in Reliquary expressions. Use allowlisted pipes (e.g. | upper).",
        )
      }
      break
    }
    return node
  }

  private parsePrimary(depth: number): AstNode {
    if (depth > MAX_AST_DEPTH) {
      throw new ReliquarySecurityError("AST_TOO_DEEP", "Expression nesting exceeds allowed depth.")
    }
    const tok = this.peek()

    if (tok.type === "number") {
      this.next()
      this.bumpCount()
      return { type: "literal", value: Number(tok.value) }
    }
    if (tok.type === "string") {
      this.next()
      this.bumpCount()
      return { type: "literal", value: tok.value }
    }
    if (tok.type === "ident") {
      this.next()
      if (tok.value === "true") {
        this.bumpCount()
        return { type: "literal", value: true }
      }
      if (tok.value === "false") {
        this.bumpCount()
        return { type: "literal", value: false }
      }
      if (tok.value === "null") {
        this.bumpCount()
        return { type: "literal", value: null }
      }
      if (tok.value === "undefined") {
        this.bumpCount()
        return { type: "literal", value: undefined }
      }
      if (isForbiddenKey(tok.value)) {
        throw new ReliquarySecurityError(
          "FORBIDDEN_IDENTIFIER",
          `Identifier "${tok.value}" is forbidden.`,
        )
      }
      this.bumpCount()
      return { type: "ident", name: tok.value }
    }
    if (this.match("punct", "(")) {
      const inner = this.parsePipe(depth + 1)
      this.expect("punct", ")")
      return inner
    }
    if (this.match("punct", "[")) {
      const elements: AstNode[] = []
      if (!this.match("punct", "]")) {
        do {
          elements.push(this.parsePipe(depth + 1))
        } while (this.match("punct", ","))
        this.expect("punct", "]")
      }
      this.bumpCount()
      return { type: "array", elements }
    }
    if (this.match("punct", "{")) {
      const properties: Array<{ key: string; value: AstNode }> = []
      if (!this.match("punct", "}")) {
        do {
          const keyTok = this.next()
          if (keyTok.type !== "ident" && keyTok.type !== "string") {
            throw new Error(`Expected object key, got "${keyTok.value}" at position ${keyTok.pos}.`)
          }
          if (isForbiddenKey(keyTok.value)) {
            throw new ReliquarySecurityError(
              "FORBIDDEN_IDENTIFIER",
              `Object key "${keyTok.value}" is forbidden.`,
            )
          }
          this.expect("punct", ":")
          const value = this.parsePipe(depth + 1)
          properties.push({ key: keyTok.value, value })
        } while (this.match("punct", ","))
        this.expect("punct", "}")
      }
      this.bumpCount()
      return { type: "object", properties }
    }

    throw new Error(`Unexpected token "${tok.value || tok.type}" at position ${tok.pos}.`)
  }
}

// ---------------------------------------------------------------------------
// Allowlisted Pure Pipes
// ---------------------------------------------------------------------------

type PipeFn = (value: unknown, ...args: unknown[]) => unknown

const SAFE_PIPES: Record<string, PipeFn> = {
  default: (v, fallback) => (v === undefined || v === null || v === "" ? fallback : v),
  upper: (v) => (v === null || v === undefined ? "" : String(v).toUpperCase()),
  lower: (v) => (v === null || v === undefined ? "" : String(v).toLowerCase()),
  trim: (v) => (v === null || v === undefined ? "" : String(v).trim()),
  length: (v) => {
    if (Array.isArray(v) || typeof v === "string") return v.length
    if (isPlainObject(v)) return Object.keys(v).length
    return 0
  },
  truncate: (v, maxLen = 80, suffix = "…") => {
    const str = v === null || v === undefined ? "" : String(v)
    const max = typeof maxLen === "number" && maxLen > 0 ? Math.floor(maxLen) : 80
    if (str.length <= max) return str
    return `${str.slice(0, max)}${typeof suffix === "string" ? suffix : "…"}`
  },
  number: (v, decimals) => {
    const n = Number(v)
    if (!Number.isFinite(n)) return ""
    if (typeof decimals === "number" && decimals >= 0 && decimals <= 10) {
      return n.toFixed(Math.floor(decimals))
    }
    return n.toLocaleString()
  },
  round: (v, decimals = 0) => {
    const n = Number(v)
    if (!Number.isFinite(n)) return 0
    const d = typeof decimals === "number" ? Math.min(10, Math.max(0, Math.floor(decimals))) : 0
    const factor = 10 ** d
    return Math.round(n * factor) / factor
  },
  date: (v, style = "medium") => {
    if (v === null || v === undefined || v === "") return ""
    const d = new Date(typeof v === "number" || typeof v === "string" ? v : String(v))
    if (Number.isNaN(d.getTime())) return ""
    if (style === "iso") return d.toISOString()
    if (style === "short") return d.toLocaleDateString()
    if (style === "time") return d.toLocaleTimeString()
    return d.toLocaleString()
  },
  json: (v, indent = 2) => {
    try {
      const space = typeof indent === "number" ? Math.min(4, Math.max(0, Math.floor(indent))) : 2
      return JSON.stringify(v, null, space)
    } catch {
      return ""
    }
  },
  join: (v, sep = ", ") => (Array.isArray(v) ? v.map((x) => (x == null ? "" : String(x))).join(String(sep)) : ""),
  slice: (v, start = 0, end) => {
    const s = typeof start === "number" ? start : 0
    const e = typeof end === "number" ? end : undefined
    if (Array.isArray(v)) return v.slice(s, e)
    if (typeof v === "string") return v.slice(s, e)
    return v
  },
  keys: (v) => (isPlainObject(v) ? Object.keys(v) : []),
  values: (v) => (isPlainObject(v) ? Object.values(v) : []),
  notEmpty: (v) => {
    if (v === null || v === undefined || v === "") return false
    if (Array.isArray(v)) return v.length > 0
    if (isPlainObject(v)) return Object.keys(v).length > 0
    return Boolean(v)
  },
}

// ---------------------------------------------------------------------------
// Evaluator
// ---------------------------------------------------------------------------

function safeGetMember(target: unknown, key: unknown): unknown {
  if (target === null || target === undefined) return undefined
  if (typeof key === "symbol") return undefined
  const keyStr = String(key)
  if (isForbiddenKey(keyStr)) return undefined

  if (Array.isArray(target)) {
    const idx = typeof key === "number" ? key : Number(keyStr)
    if (Number.isInteger(idx) && idx >= 0 && idx < target.length) {
      return target[idx]
    }
    if (keyStr === "length") return target.length
    return undefined
  }

  if (isPlainObject(target)) {
    if (Object.hasOwn(target, keyStr)) {
      const val = target[keyStr]
      if (typeof val === "function") return undefined
      return val
    }
    return undefined
  }

  return undefined
}

function evaluateNode(node: AstNode, scope: Record<string, unknown>, depth = 0): unknown {
  if (depth > MAX_AST_DEPTH) {
    throw new ReliquarySecurityError("AST_TOO_DEEP", "Evaluation depth exceeded limit.")
  }

  switch (node.type) {
    case "literal":
      return node.value
    case "ident":
      if (isForbiddenKey(node.name)) return undefined
      if (Object.hasOwn(scope, node.name)) {
        const val = scope[node.name]
        return typeof val === "function" ? undefined : val
      }
      return undefined
    case "member": {
      const obj = evaluateNode(node.object, scope, depth + 1)
      const prop = node.computed ? evaluateNode(node.property, scope, depth + 1) : (node.property as { value: unknown }).value
      return safeGetMember(obj, prop)
    }
    case "unary": {
      const val = evaluateNode(node.argument, scope, depth + 1)
      if (node.op === "!") return !val
      if (node.op === "-") return -Number(val)
      return +Number(val)
    }
    case "binary": {
      if (node.op === "&&") {
        const l = evaluateNode(node.left, scope, depth + 1)
        return l ? evaluateNode(node.right, scope, depth + 1) : l
      }
      if (node.op === "||") {
        const l = evaluateNode(node.left, scope, depth + 1)
        return l ? l : evaluateNode(node.right, scope, depth + 1)
      }
      if (node.op === "??") {
        const l = evaluateNode(node.left, scope, depth + 1)
        return l !== null && l !== undefined ? l : evaluateNode(node.right, scope, depth + 1)
      }
      const l = evaluateNode(node.left, scope, depth + 1)
      const r = evaluateNode(node.right, scope, depth + 1)
      switch (node.op) {
        case "===":
          return l === r
        case "!==":
          return l !== r
        case "==":
          return l == r
        case "!=":
          return l != r
        case "<":
          return (l as number) < (r as number)
        case "<=":
          return (l as number) <= (r as number)
        case ">":
          return (l as number) > (r as number)
        case ">=":
          return (l as number) >= (r as number)
        case "+":
          if (typeof l === "string" || typeof r === "string") {
            return `${l ?? ""}${r ?? ""}`
          }
          return Number(l) + Number(r)
        case "-":
          return Number(l) - Number(r)
        case "*":
          return Number(l) * Number(r)
        case "/": {
          const denom = Number(r)
          return denom === 0 ? 0 : Number(l) / denom
        }
        case "%": {
          const denom = Number(r)
          return denom === 0 ? 0 : Number(l) % denom
        }
        default:
          return undefined
      }
    }
    case "conditional":
      return evaluateNode(node.test, scope, depth + 1)
        ? evaluateNode(node.consequent, scope, depth + 1)
        : evaluateNode(node.alternate, scope, depth + 1)
    case "pipe": {
      const fn = Object.hasOwn(SAFE_PIPES, node.name) ? SAFE_PIPES[node.name] : undefined
      if (!fn) return undefined
      const input = evaluateNode(node.input, scope, depth + 1)
      const args = node.args.map((a) => evaluateNode(a, scope, depth + 1))
      return fn(input, ...args)
    }
    case "array":
      return node.elements.map((el) => evaluateNode(el, scope, depth + 1))
    case "object": {
      const out: Record<string, unknown> = {}
      for (const prop of node.properties) {
        if (!isForbiddenKey(prop.key)) {
          out[prop.key] = evaluateNode(prop.value, scope, depth + 1)
        }
      }
      return out
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const parsedAstCache = new Map<string, AstNode>()

export function parseExpression(expr: string): AstNode {
  const cached = parsedAstCache.get(expr)
  if (cached) return cached
  const tokens = tokenize(expr.trim())
  const ast = new ExpressionParser(tokens).parse()
  if (parsedAstCache.size > 500) {
    parsedAstCache.clear()
  }
  parsedAstCache.set(expr, ast)
  return ast
}

export function validateExpression(expr: string): { ok: true } | { ok: false; error: string } {
  try {
    const trimmed = expr.trim()
    if (!trimmed) return { ok: false, error: "Expression cannot be empty." }
    parseExpression(trimmed)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export function evaluateExpression(
  expr: string,
  scope: Partial<ReliquaryEvaluationScope> & Record<string, unknown>,
): unknown {
  const trimmed = expr.trim()
  if (!trimmed) return undefined
  try {
    const ast = parseExpression(trimmed)
    return evaluateNode(ast, scope as Record<string, unknown>, 0)
  } catch {
    return undefined
  }
}

export function evaluateExpressionStrict(
  expr: string,
  scope: Partial<ReliquaryEvaluationScope> & Record<string, unknown>,
): unknown {
  const ast = parseExpression(expr.trim())
  return evaluateNode(ast, scope as Record<string, unknown>, 0)
}

const SINGLE_BINDING_RE = /^\{\{([\s\S]+?)\}\}$/
const TEMPLATE_BINDING_GLOBAL_RE = /\{\{([\s\S]+?)\}\}/g

export function containsTemplateBinding(value: unknown): boolean {
  if (typeof value !== "string") return false
  TEMPLATE_BINDING_GLOBAL_RE.lastIndex = 0
  return TEMPLATE_BINDING_GLOBAL_RE.test(value)
}

export function extractTemplateExpressions(value: string): string[] {
  const found: string[] = []
  TEMPLATE_BINDING_GLOBAL_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TEMPLATE_BINDING_GLOBAL_RE.exec(value)) !== null) {
    found.push(m[1]!.trim())
  }
  return found
}

/**
 * Evaluates a value that may be:
 * - A pure single binding ("{{ results.items }}") -> returns the raw typed value (array/object/number/boolean/string)
 * - An interpolated template ("Hello {{ results.name }}!") -> returns the interpolated string
 * - Any literal -> returns as-is
 */
export function resolveBindingValue(
  value: unknown,
  scope: Partial<ReliquaryEvaluationScope> & Record<string, unknown>,
): unknown {
  if (typeof value !== "string") return value
  const single = value.trim().match(SINGLE_BINDING_RE)
  if (single) {
    return evaluateExpression(single[1]!, scope)
  }
  if (!containsTemplateBinding(value)) return value
  return resolveTemplateString(value, scope)
}

export function resolveTemplateString(
  template: string,
  scope: Partial<ReliquaryEvaluationScope> & Record<string, unknown>,
): string {
  TEMPLATE_BINDING_GLOBAL_RE.lastIndex = 0
  return template.replace(TEMPLATE_BINDING_GLOBAL_RE, (_match, expr: string) => {
    const val = evaluateExpression(expr, scope)
    if (val === null || val === undefined) return ""
    if (typeof val === "object") {
      try {
        return JSON.stringify(val)
      } catch {
        return ""
      }
    }
    return String(val)
  })
}

export function listSafePipes(): readonly string[] {
  return Object.keys(SAFE_PIPES)
}

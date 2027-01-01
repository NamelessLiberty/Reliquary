import { describe, expect, test } from "bun:test"
import {
  containsTemplateBinding,
  evaluateExpression,
  evaluateExpressionStrict,
  resolveBindingValue,
  resolveTemplateString,
  validateExpression,
} from "../src/engine/expression-ast"
import {
  assertResolvedApiPathAllowed,
  isSafeHttpUrl,
  sanitizeComponentProps,
  validateApiQueryPolicy,
} from "../src/engine/security"
import { validateReliquarySchema } from "../src/engine/ast-utils"
import { GENERATED_COMPONENT_MANIFEST } from "../src/registry/generated-manifest"

const SAMPLE_SCOPE = {
  state: { count: 3, active: true, name: "Alice" },
  results: {
    post: {
      title: "Hello Reliquary",
      items: [{ id: "a", label: "First" }, { id: "b", label: "Second" }],
      empty: null,
    },
  },
  queries: {},
  t: { greeting: "Bonjour" },
  locale: "fr",
  defaultLocale: "en",
}

describe("Reliquary v2 Zero-Eval Expression AST", () => {
  test("resolves nested paths, template strings, pipes, math, and ternaries", () => {
    expect(evaluateExpression("results.post.title", SAMPLE_SCOPE)).toBe("Hello Reliquary")
    expect(evaluateExpression("results.post.items[1].label", SAMPLE_SCOPE)).toBe("Second")
    expect(evaluateExpression("state.count * 2 + 1", SAMPLE_SCOPE)).toBe(7)
    expect(evaluateExpression("state.active ? 'ON' : 'OFF'", SAMPLE_SCOPE)).toBe("ON")
    expect(evaluateExpression("results.post.empty ?? 'fallback'", SAMPLE_SCOPE)).toBe("fallback")
    expect(evaluateExpression("results.post.title | upper", SAMPLE_SCOPE)).toBe("HELLO RELIQUARY")
    expect(evaluateExpression("results.post.items | length", SAMPLE_SCOPE)).toBe(2)
    expect(evaluateExpression("results.post.empty | default('N/A')", SAMPLE_SCOPE)).toBe("N/A")
    expect(evaluateExpression("results.post.title | truncate(5, '…')", SAMPLE_SCOPE)).toBe("Hello…")
    expect(resolveTemplateString("{{ t.greeting }}, {{ results.post.title }}!", SAMPLE_SCOPE)).toBe(
      "Bonjour, Hello Reliquary!",
    )
    expect(resolveBindingValue("{{ results.post.items }}", SAMPLE_SCOPE)).toEqual([
      { id: "a", label: "First" },
      { id: "b", label: "Second" },
    ])
    expect(containsTemplateBinding("Title: {{ results.title }}")).toBe(true)
    expect(containsTemplateBinding("Plain text")).toBe(false)
  })

  test("blocks eval, Function, prototype pollution, globals, and direct calls", () => {
    const blocked = [
      "eval('1+1')",
      "Function('return 1')()",
      "results.constructor.constructor('alert(1)')()",
      "state.__proto__.polluted",
      "results.prototype",
      "window.location",
      "document.cookie",
      "globalThis.fetch('/x')",
      "process.env.SECRET",
      "Bun.file('/etc/passwd')",
      "results.post.title | unknownPipe",
    ]
    for (const expr of blocked) {
      const check = validateExpression(expr)
      expect(check.ok).toBe(false)
      expect(() => evaluateExpressionStrict(expr, SAMPLE_SCOPE)).toThrow()
    }
  })

  test("enforces AST length and depth limits", () => {
    const deep = "(".repeat(40) + "1" + ")".repeat(40)
    expect(validateExpression(deep).ok).toBe(false)
    expect(validateExpression("a".repeat(3000)).ok).toBe(false)
  })
})

describe("Reliquary v2 Security Policies", () => {
  test("sanitizes unsafe URLs and forbidden React props", () => {
    expect(isSafeHttpUrl("/spaces/docs")).toBe(true)
    expect(isSafeHttpUrl("https://example.com")).toBe(true)
    expect(isSafeHttpUrl("mailto:test@example.com")).toBe(true)
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false)
    expect(isSafeHttpUrl("JaVaScRiPt:alert(1)")).toBe(false)
    expect(isSafeHttpUrl("vbscript:msgbox(1)")).toBe(false)
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false)
    expect(isSafeHttpUrl("data:image/svg+xml;base64,PHN2Zz4=", true)).toBe(false)
    expect(isSafeHttpUrl("data:image/png;base64,AAAA", true)).toBe(true)

    const sanitized = sanitizeComponentProps("Button", {
      href: "javascript:alert(1)",
      dangerouslySetInnerHTML: { __html: "<img src=x onerror=alert(1)>" },
      onClick: () => {},
      variant: "primary",
    })
    expect(sanitized).toEqual({ variant: "primary" })
  })

  test("enforces GET/HEAD on load and blocks sensitive endpoints & traversal", () => {
    expect(() =>
      validateApiQueryPolicy({
        id: "ok",
        targetAppId: "eleuthia",
        method: "GET",
        path: "/apps",
        trigger: "onLoad",
      }),
    ).not.toThrow()

    // POST onLoad must be blocked
    expect(() =>
      validateApiQueryPolicy({
        id: "badPost",
        targetAppId: "eleuthia",
        method: "POST",
        path: "/items",
        trigger: "onLoad",
      }),
    ).toThrow()

    // DELETE during onDepsChange must be blocked
    expect(() =>
      validateApiQueryPolicy(
        {
          id: "badDel",
          targetAppId: "reliquary",
          method: "DELETE",
          path: "/reliquary/spaces/abc",
          trigger: "manual",
        },
        "onDepsChange",
      ),
    ).toThrow()

    // Sensitive routes & traversal bypasses must be blocked
    expect(() => assertResolvedApiPathAllowed("/auth/login")).toThrow()
    expect(() => assertResolvedApiPathAllowed("/ciphers/list")).toThrow()
    expect(() => assertResolvedApiPathAllowed("/reliquary/../auth/login")).toThrow()
    expect(() => assertResolvedApiPathAllowed("https://evil.example/steal")).toThrow()
  })

  test("validates schema and rejects malicious nodes/queries", () => {
    const bad = validateReliquarySchema({
      version: 2,
      queries: [
        { id: "m", targetAppId: "eleuthia", method: "POST", path: "/items", trigger: "onLoad" },
      ],
      root: { id: "root", type: "Stack", children: [] },
    })
    expect(bad.ok).toBe(false)

    const good = validateReliquarySchema({
      version: 2,
      root: {
        id: "root",
        type: "Stack",
        children: [{ id: "t", type: "Text", children: ["{{ results.title | default('Hi') }}"] }],
      },
    })
    expect(good.ok).toBe(true)
  })
})

describe("Generated Component Registry Manifest", () => {
  test("contains Hephaestus + sibling Lib components with typed prop metadata", () => {
    expect(GENERATED_COMPONENT_MANIFEST.length).toBeGreaterThan(300)
    const btn = GENERATED_COMPONENT_MANIFEST.find((e) => e.key === "Button")
    expect(btn).toBeDefined()
    expect(btn?.props.some((p) => p.name === "variant" && p.kind === "enum" && (p.options?.length ?? 0) > 0)).toBe(true)
    const gen = GENERATED_COMPONENT_MANIFEST.find((e) => e.key === "akaromi:PasswordGenerator")
    expect(gen).toBeDefined()
    const prov = GENERATED_COMPONENT_MANIFEST.find((e) => e.key === "akaromi:AkaromiVaultProvider")
    expect(prov?.isProvider).toBe(true)
    const search = GENERATED_COMPONENT_MANIFEST.find((e) => e.key === "kiroshi:KiroshiSearchInput")
    expect(search).toBeDefined()
  })
})

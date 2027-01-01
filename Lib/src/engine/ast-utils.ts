import { GENERATED_COMPONENT_MANIFEST, type GeneratedComponentEntry } from "../registry/generated-manifest"
import { extractTemplateExpressions, validateExpression } from "./expression-ast"
import {
  FORBIDDEN_PROP_NAMES,
  MAX_TREE_DEPTH,
  MAX_TREE_NODES,
  validateApiQueryPolicy,
} from "./security"
import type {
  NodePath,
  ReliquaryChild,
  ReliquaryNode,
  ReliquarySchema,
  ReliquarySchemaV1,
  TranslatableString,
} from "./types"

const MANIFEST_MAP = new Map<string, GeneratedComponentEntry>(
  GENERATED_COMPONENT_MANIFEST.map((entry) => [entry.key, entry]),
)

export function getManifestEntry(type: string): GeneratedComponentEntry | undefined {
  return MANIFEST_MAP.get(type) ?? MANIFEST_MAP.get(type.replace(/^hephaestus:/i, ""))
}

export function createNodeId(prefix = "n"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`
}

export function createNodeFromManifest(type: string): ReliquaryNode {
  const entry = getManifestEntry(type)
  const baseNode: ReliquaryNode = {
    id: createNodeId(),
    type: entry?.key ?? type,
    props: {},
    children: [],
  }

  // Ergonomic starter trees for common compound Hephaestus components
  switch (baseNode.type) {
    case "Card":
      baseNode.children = [
        {
          id: createNodeId(),
          type: "CardHeader",
          children: [
            { id: createNodeId(), type: "CardTitle", children: ["Card Title"] },
            { id: createNodeId(), type: "CardDescription", children: ["Card description"] },
          ],
        },
        {
          id: createNodeId(),
          type: "CardContent",
          children: [{ id: createNodeId(), type: "Text", children: ["Card content goes here."] }],
        },
      ]
      return baseNode
    case "Alert":
      baseNode.props = { priority: "low" }
      baseNode.children = [
        { id: createNodeId(), type: "AlertHeader", children: ["Heads up"] },
        { id: createNodeId(), type: "AlertBody", children: ["Informational message."] },
      ]
      return baseNode
    case "Button":
      baseNode.children = ["Click me"]
      return baseNode
    case "Badge":
      baseNode.children = ["Badge"]
      return baseNode
    case "Header":
      baseNode.children = ["Section Heading"]
      return baseNode
    case "Text":
      baseNode.children = ["Enter text or {{ results.title }}"]
      return baseNode
    case "Grid":
      baseNode.props = { columns: 2, gap: "m" }
      return baseNode
    case "Stack":
      baseNode.props = { direction: "column", gap: "m" }
      return baseNode
    case "Tabs":
      baseNode.props = { defaultValue: "tab-1" }
      baseNode.children = [
        {
          id: createNodeId(),
          type: "TabsList",
          children: [
            { id: createNodeId(), type: "TabsTrigger", props: { value: "tab-1" }, children: ["Overview"] },
            { id: createNodeId(), type: "TabsTrigger", props: { value: "tab-2" }, children: ["Details"] },
          ],
        },
        {
          id: createNodeId(),
          type: "TabsContent",
          props: { value: "tab-1" },
          children: [{ id: createNodeId(), type: "Text", children: ["Overview content"] }],
        },
        {
          id: createNodeId(),
          type: "TabsContent",
          props: { value: "tab-2" },
          children: [{ id: createNodeId(), type: "Text", children: ["Details content"] }],
        },
      ]
      return baseNode
    default:
      if (entry?.textContent) {
        baseNode.children = [entry.label]
      }
      if (!entry?.acceptsChildren) {
        delete baseNode.children
      }
      return baseNode
  }
}

export function normalizeNodeIds(node: ReliquaryNode | (Omit<ReliquaryNode, "id"> & { id?: string })): ReliquaryNode {
  return {
    ...node,
    id: node.id && typeof node.id === "string" ? node.id : createNodeId(),
    children: node.children?.map((child) => {
      if (typeof child === "object" && child !== null && "type" in child) {
        return normalizeNodeIds(child as ReliquaryNode)
      }
      return child
    }),
  }
}

export function upgradeSchemaToV2(input: ReliquarySchema | ReliquarySchemaV1): ReliquarySchema {
  if (input.version === 2) {
    return {
      ...input,
      config: {
        enabledProviders: input.config?.enabledProviders ?? [],
        showProviderComponents: input.config?.showProviderComponents ?? false,
        maxWidth: input.config?.maxWidth ?? "xl",
        padding: input.config?.padding ?? "page",
      },
      state: input.state ?? [],
      queries: input.queries ?? [],
      i18n: input.i18n ?? {
        defaultLocale: "en",
        enabledLocales: ["en"],
        messages: { en: {} },
      },
      root: normalizeNodeIds(input.root),
    }
  }
  return {
    version: 2,
    meta: input.meta,
    config: {
      enabledProviders: [],
      showProviderComponents: false,
      maxWidth: "xl",
      padding: "page",
    },
    state: [],
    queries: [],
    i18n: {
      defaultLocale: "en",
      enabledLocales: ["en"],
      messages: { en: {} },
    },
    root: normalizeNodeIds(input.root),
  }
}

export function validateReliquarySchema(
  raw: unknown,
): { ok: true; schema: ReliquarySchema } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Schema must be a JSON object." }
  }
  const obj = raw as Record<string, unknown>
  if (obj.version !== 1 && obj.version !== 2) {
    return { ok: false, error: `Unsupported schema version: ${String(obj.version)}. Expected 1 or 2.` }
  }
  if (typeof obj.root !== "object" || obj.root === null || Array.isArray(obj.root)) {
    return { ok: false, error: "Schema must define a root component node." }
  }

  let nodeCount = 0
  const walkNode = (node: unknown, depth: number): string | null => {
    if (depth > MAX_TREE_DEPTH) return `Component tree exceeds max depth of ${MAX_TREE_DEPTH}.`
    nodeCount++
    if (nodeCount > MAX_TREE_NODES) return `Component tree exceeds max node count of ${MAX_TREE_NODES}.`
    if (typeof node !== "object" || node === null || Array.isArray(node)) {
      return "Component node must be an object."
    }
    const n = node as Record<string, unknown>
    if (typeof n.type !== "string" || !n.type.trim()) {
      return "Component node is missing a valid string 'type'."
    }
    if (typeof n.$if === "string" && n.$if.trim()) {
      const check = validateExpression(n.$if)
      if (!check.ok) return `Invalid $if expression on ${n.type}: ${check.error}`
    }
    if (typeof n.$each === "object" && n.$each !== null) {
      const each = n.$each as Record<string, unknown>
      if (typeof each.source !== "string" || !each.source.trim()) {
        return `$each.source is required on ${n.type}.`
      }
      const check = validateExpression(each.source)
      if (!check.ok) return `Invalid $each.source expression on ${n.type}: ${check.error}`
    }
    if (n.props && typeof n.props === "object" && !Array.isArray(n.props)) {
      for (const [k, v] of Object.entries(n.props as Record<string, unknown>)) {
        if (FORBIDDEN_PROP_NAMES.has(k)) {
          return `Forbidden prop "${k}" on ${n.type}.`
        }
        if (typeof v === "string") {
          for (const expr of extractTemplateExpressions(v)) {
            const check = validateExpression(expr)
            if (!check.ok) return `Invalid expression "{{ ${expr} }}" in ${n.type}.${k}: ${check.error}`
          }
        }
      }
    }
    if (Array.isArray(n.children)) {
      for (const child of n.children) {
        if (typeof child === "string") {
          for (const expr of extractTemplateExpressions(child)) {
            const check = validateExpression(expr)
            if (!check.ok) return `Invalid expression "{{ ${expr} }}" in ${n.type}: ${check.error}`
          }
        } else if (typeof child === "object" && child !== null && "type" in child) {
          const err = walkNode(child, depth + 1)
          if (err) return err
        }
      }
    }
    return null
  }

  const treeErr = walkNode(obj.root, 0)
  if (treeErr) return { ok: false, error: treeErr }

  const upgraded = upgradeSchemaToV2(obj as unknown as ReliquarySchema | ReliquarySchemaV1)
  for (const q of upgraded.queries ?? []) {
    try {
      validateApiQueryPolicy(q)
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  return { ok: true, schema: upgraded }
}

// ---------------------------------------------------------------------------
// Immutable Node Path Helpers
// ---------------------------------------------------------------------------

export function getNodeByPath(root: ReliquaryNode, path: NodePath): ReliquaryNode | null {
  let current: ReliquaryNode = root
  for (const idx of path) {
    const child = current.children?.[idx]
    if (!child || typeof child !== "object" || !("type" in child)) return null
    current = child as ReliquaryNode
  }
  return current
}

export function updateNodeByPath(
  root: ReliquaryNode,
  path: NodePath,
  updater: (node: ReliquaryNode) => ReliquaryNode,
): ReliquaryNode {
  if (path.length === 0) return updater(root)
  const [idx, ...rest] = path
  const children = [...(root.children ?? [])]
  const child = children[idx!]
  if (!child || typeof child !== "object" || !("type" in child)) return root
  children[idx!] = updateNodeByPath(child as ReliquaryNode, rest, updater)
  return { ...root, children }
}

export function insertChildNode(
  root: ReliquaryNode,
  parentPath: NodePath,
  newNode: ReliquaryNode,
  index?: number,
): ReliquaryNode {
  return updateNodeByPath(root, parentPath, (parent) => {
    const children = [...(parent.children ?? [])]
    if (index === undefined || index < 0 || index > children.length) {
      children.push(newNode)
    } else {
      children.splice(index, 0, newNode)
    }
    return { ...parent, children }
  })
}

export function insertNodeAdjacent(
  root: ReliquaryNode,
  targetPath: NodePath,
  newNode: ReliquaryNode,
  position: "before" | "after",
): ReliquaryNode {
  if (targetPath.length === 0) {
    return insertChildNode(root, [], newNode)
  }
  const parentPath = targetPath.slice(0, -1)
  const idx = targetPath[targetPath.length - 1]!
  return insertChildNode(root, parentPath, newNode, position === "before" ? idx : idx + 1)
}

export function deleteNodeByPath(root: ReliquaryNode, path: NodePath): ReliquaryNode {
  if (path.length === 0) return root
  const parentPath = path.slice(0, -1)
  const idx = path[path.length - 1]!
  return updateNodeByPath(root, parentPath, (parent) => {
    const children = [...(parent.children ?? [])]
    children.splice(idx, 1)
    return { ...parent, children }
  })
}

export function duplicateNodeByPath(root: ReliquaryNode, path: NodePath): { root: ReliquaryNode; nextPath: NodePath } {
  if (path.length === 0) return { root, nextPath: [] }
  const target = getNodeByPath(root, path)
  if (!target) return { root, nextPath: path }
  const cloned = reIdSubtree(structuredClone(target))
  const parentPath = path.slice(0, -1)
  const idx = path[path.length - 1]!
  return {
    root: insertChildNode(root, parentPath, cloned, idx + 1),
    nextPath: [...parentPath, idx + 1],
  }
}

export function moveNodeByPath(
  root: ReliquaryNode,
  path: NodePath,
  direction: "up" | "down",
): { root: ReliquaryNode; nextPath: NodePath } {
  if (path.length === 0) return { root, nextPath: [] }
  const parentPath = path.slice(0, -1)
  const idx = path[path.length - 1]!
  const parent = getNodeByPath(root, parentPath)
  const len = parent?.children?.length ?? 0
  const swapIdx = direction === "up" ? idx - 1 : idx + 1
  if (swapIdx < 0 || swapIdx >= len) return { root, nextPath: path }
  const updated = updateNodeByPath(root, parentPath, (p) => {
    const children = [...(p.children ?? [])]
    const tmp = children[idx]!
    children[idx] = children[swapIdx]!
    children[swapIdx] = tmp
    return { ...p, children }
  })
  return { root: updated, nextPath: [...parentPath, swapIdx] }
}

function reIdSubtree(node: ReliquaryNode): ReliquaryNode {
  return {
    ...node,
    id: createNodeId(),
    children: node.children?.map((child) => {
      if (typeof child === "object" && child !== null && "type" in child) {
        return reIdSubtree(child as ReliquaryNode)
      }
      return child
    }),
  }
}

export function resolveTranslatableText(
  value: TranslatableString | undefined,
  locale: string,
  defaultLocale: string,
  messages: Record<string, string>,
): string {
  if (value === undefined) return ""
  if (typeof value === "string") return value
  if (value.key && Object.hasOwn(messages, value.key)) {
    return messages[value.key]!
  }
  return value.$t[locale] ?? value.$t[defaultLocale] ?? Object.values(value.$t)[0] ?? ""
}

export interface InlineTranslationRef {
  path: NodePath
  location: "child" | "prop"
  propName?: string
  index?: number
  label: string
  value: { $t: Record<string, string>; key?: string }
}

export function collectInlineTranslations(root: ReliquaryNode): InlineTranslationRef[] {
  const refs: InlineTranslationRef[] = []
  const walk = (node: ReliquaryNode, path: NodePath) => {
    if (node.props) {
      for (const [propName, val] of Object.entries(node.props)) {
        if (typeof val === "object" && val !== null && !Array.isArray(val) && "$t" in val) {
          refs.push({
            path,
            location: "prop",
            propName,
            label: `${node.type}.${propName}`,
            value: val as { $t: Record<string, string>; key?: string },
          })
        }
      }
    }
    if (node.children) {
      node.children.forEach((child: ReliquaryChild, idx) => {
        if (typeof child === "object" && child !== null && "$t" in child) {
          refs.push({
            path,
            location: "child",
            index: idx,
            label: `${node.type} child #${idx + 1}`,
            value: child as { $t: Record<string, string>; key?: string },
          })
        } else if (typeof child === "object" && child !== null && "type" in child) {
          walk(child as ReliquaryNode, [...path, idx])
        }
      })
    }
  }
  walk(root, [])
  return refs
}

"use client"

import * as React from "react"
import * as Hephaestus from "@NamelessLiberty/hephaestus"
import { GENERATED_COMPONENT_MANIFEST, type GeneratedComponentEntry } from "./generated-manifest"

export type ReliquaryModuleLoader = () => Promise<Record<string, unknown>>

export type ReliquaryLibLoaders = Record<string, ReliquaryModuleLoader>

export interface ReliquaryProviderRegistration {
  appId: string
  label: string
  description: string
  loader: () => Promise<React.ComponentType<{ children: React.ReactNode }>>
}

const MANIFEST_BY_KEY = new Map<string, GeneratedComponentEntry>(
  GENERATED_COMPONENT_MANIFEST.map((entry) => [entry.key, entry]),
)

const loadedModulesCache = new Map<string, Record<string, unknown>>()
const inflightModuleLoads = new Map<string, Promise<Record<string, unknown>>>()
const moduleLoadListeners = new Set<() => void>()

export function subscribeModuleLoaded(listener: () => void): () => void {
  moduleLoadListeners.add(listener)
  return () => {
    moduleLoadListeners.delete(listener)
  }
}

function notifyModuleLoaded() {
  for (const listener of moduleLoadListeners) {
    listener()
  }
}

function getLoaderKey(sourceApp: string, exportSubpath: string): string {
  return exportSubpath === "." ? sourceApp : `${sourceApp}:${exportSubpath}`
}

export function resolveSyncComponent(
  key: string,
  libLoaders?: ReliquaryLibLoaders,
): {
  component: React.ComponentType<any> | null
  entry: GeneratedComponentEntry | undefined
  needsLoad: boolean
} {
  const entry = MANIFEST_BY_KEY.get(key) ?? MANIFEST_BY_KEY.get(key.replace(/^hephaestus:/i, ""))

  // Direct Hephaestus export
  if (!entry || entry.sourceApp === "hephaestus") {
    const lookupName = entry?.name ?? key.replace(/^hephaestus:/i, "")
    const fromNamespace = (Hephaestus as Record<string, unknown>)[lookupName]
    if (isValidReactComponent(fromNamespace)) {
      return { component: fromNamespace as React.ComponentType<any>, entry, needsLoad: false }
    }
    const fromRegistry = Hephaestus.resolveHephaestusComponent(lookupName)
    if (fromRegistry) {
      return { component: fromRegistry as React.ComponentType<any>, entry, needsLoad: false }
    }
    return { component: null, entry, needsLoad: false }
  }

  // Sibling app *-lib export via pluggable libLoaders
  const loaderKey = getLoaderKey(entry.sourceApp, entry.exportSubpath)
  const cachedMod = loadedModulesCache.get(loaderKey) ?? loadedModulesCache.get(entry.sourceApp)
  if (cachedMod) {
    const comp = cachedMod[entry.name]
    if (isValidReactComponent(comp)) {
      return { component: comp as React.ComponentType<any>, entry, needsLoad: false }
    }
    return { component: null, entry, needsLoad: false }
  }

  const hasLoader = Boolean(libLoaders?.[loaderKey] ?? libLoaders?.[entry.sourceApp])
  return { component: null, entry, needsLoad: hasLoader }
}

export async function loadLibModule(
  sourceApp: string,
  exportSubpath: string,
  libLoaders?: ReliquaryLibLoaders,
): Promise<Record<string, unknown> | null> {
  if (!libLoaders) return null
  const loaderKey = getLoaderKey(sourceApp, exportSubpath)
  if (loadedModulesCache.has(loaderKey)) return loadedModulesCache.get(loaderKey)!
  if (loadedModulesCache.has(sourceApp) && exportSubpath === ".") return loadedModulesCache.get(sourceApp)!

  const loader = libLoaders[loaderKey] ?? libLoaders[sourceApp]
  if (!loader) return null

  const activeKey = libLoaders[loaderKey] ? loaderKey : sourceApp
  let promise = inflightModuleLoads.get(activeKey)
  if (!promise) {
    promise = loader()
      .then((mod) => {
        loadedModulesCache.set(activeKey, mod)
        notifyModuleLoaded()
        return mod
      })
      .finally(() => {
        inflightModuleLoads.delete(activeKey)
      })
    inflightModuleLoads.set(activeKey, promise)
  }
  return promise
}

function isValidReactComponent(value: unknown): boolean {
  if (typeof value === "function") return true
  if (typeof value === "object" && value !== null && "$$typeof" in value) return true
  return false
}

export function getComponentManifest(): readonly GeneratedComponentEntry[] {
  return GENERATED_COMPONENT_MANIFEST
}

export function getAvailableSourceApps(): string[] {
  const apps = new Set<string>()
  for (const entry of GENERATED_COMPONENT_MANIFEST) {
    apps.add(entry.sourceApp)
  }
  return Array.from(apps).sort()
}

"use client"

import type * as React from "react"
import type { ReliquaryLibLoaders, ReliquaryProviderRegistration } from "@NamelessLiberty/reliquary-lib"

/**
 * Lazy dynamic importers for every sibling NamelessLiberty `*-lib` package.
 * Pages only download a package's chunk when a node on that page actually uses it.
 */
export const ALL_LIB_LOADERS: ReliquaryLibLoaders = {
  akaromi: () => import("@NamelessLiberty/akaromi-lib") as Promise<Record<string, unknown>>,
  eleuthia: () => import("@NamelessLiberty/eleuthia-lib") as Promise<Record<string, unknown>>,
  "eleuthia:./react": () => import("@NamelessLiberty/eleuthia-lib/react") as Promise<Record<string, unknown>>,
  kiroshi: () => import("@NamelessLiberty/kiroshi-lib") as Promise<Record<string, unknown>>,
  amadeus: () => import("@NamelessLiberty/amadeus-lib") as Promise<Record<string, unknown>>,
  apertune: () => import("@NamelessLiberty/apertune-lib") as Promise<Record<string, unknown>>,
  astra: () => import("@NamelessLiberty/astra-lib") as Promise<Record<string, unknown>>,
  borealis: () => import("@NamelessLiberty/borealis-lib") as Promise<Record<string, unknown>>,
  lynx: () => import("@NamelessLiberty/lynx-lib") as Promise<Record<string, unknown>>,
  minerva: () => import("@NamelessLiberty/minerva-lib") as Promise<Record<string, unknown>>,
  nyxis: () => import("@NamelessLiberty/nyxis-lib") as Promise<Record<string, unknown>>,
  spica: () => import("@NamelessLiberty/spica-lib") as Promise<Record<string, unknown>>,
  vex: () => import("@NamelessLiberty/vex-lib") as Promise<Record<string, unknown>>,
}

/**
 * Optional app context providers that users can opt into per page in
 * Page Config -> App Context Providers.
 */
export const ALL_APP_PROVIDERS: ReliquaryProviderRegistration[] = [
  {
    appId: "akaromi",
    label: "Akaromi Vault Provider",
    description: "Required by Akaromi vault widgets (TotpCodeDisplay, encrypted generators).",
    loader: () =>
      import("@NamelessLiberty/akaromi-lib").then(
        (m) => m.AkaromiVaultProvider as React.ComponentType<{ children: React.ReactNode }>,
      ),
  },
]

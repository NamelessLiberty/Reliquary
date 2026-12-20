"use client"

import * as React from "react"
import { AppProvider } from "@NamelessLiberty/eleuthia-lib/react"
import type { AppSettingsLoader } from "@NamelessLiberty/eleuthia-lib/react"

const settingsLoaders: Record<string, AppSettingsLoader> = {
  reliquary: () => import("@NamelessLiberty/reliquary-lib/settings"),
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  return <AppProvider settingsLoaders={settingsLoaders}>{children}</AppProvider>
}

"use client"

import * as React from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, IconBell, IconSettings } from "@NamelessLiberty/hephaestus"
import { AppNotificationsSettings, type AppSettingsTab } from "@NamelessLiberty/eleuthia-lib/react"

function ReliquaryGeneralSettings() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Reliquary Settings</CardTitle>
        <CardDescription>Configure preferences for Reliquary.</CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        No Reliquary-specific settings configured yet.
      </CardContent>
    </Card>
  )
}

function ReliquaryNotificationsSettings() {
  return <AppNotificationsSettings appId="reliquary" appName="Reliquary" />
}

export const settingsTabs: AppSettingsTab[] = [
  {
    id: "general",
    label: "General",
    icon: <IconSettings className="size-4" />,
    component: ReliquaryGeneralSettings,
  },
  {
    id: "notifications",
    label: "Notifications",
    icon: <IconBell className="size-4" />,
    component: ReliquaryNotificationsSettings,
  },
]

export default settingsTabs

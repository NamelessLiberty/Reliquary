"use client"

import * as React from "react"
import { fetchWithAuthRefresh } from "@NamelessLiberty/eleuthia-lib/auth-fetch"
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  SUPPORTED_LOCALES,
  Switch,
  useAlertBus,
  IconBell,
  IconLock,
  IconLockOpen,
  IconSettings,
} from "@NamelessLiberty/hephaestus"
import { AppNotificationsSettings, type AppSettingsTab } from "@NamelessLiberty/eleuthia-lib/react"
import { appMeta } from "./config"

const APP_HEADERS = { "x-target-app": appMeta.id }

interface ReliquaryPrefs {
  defaultEditSubMode: "build" | "interact"
  inspectorSide: "left" | "right"
  showBindingBadges: boolean
  defaultLocale: string
}

interface ActiveLockItem {
  pageId: string
  pageSlug: string
  pageTitle: string
  spaceId: string
  spaceSlug: string
  spaceTitle: string
  lockExpiresAt: string | null
}

async function relSettingsFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithAuthRefresh(`/elysia${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...APP_HEADERS,
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers as Record<string, string> | undefined),
    },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`)
  return data as T
}

function ReliquaryGeneralSettings() {
  const alertBus = useAlertBus()
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [prefs, setPrefs] = React.useState<ReliquaryPrefs>({
    defaultEditSubMode: "build",
    inspectorSide: "right",
    showBindingBadges: true,
    defaultLocale: "en",
  })

  React.useEffect(() => {
    let active = true
    void relSettingsFetch<{ preferences: ReliquaryPrefs }>("/reliquary/settings")
      .then((res) => {
        if (active && res.preferences) setPrefs(res.preferences)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const handleSave = async () => {
    setSaving(true)
    try {
      await relSettingsFetch("/reliquary/settings", {
        method: "PATCH",
        body: JSON.stringify(prefs),
      })
      alertBus.addAlert({ header: "Reliquary editor preferences saved", priority: "low", duration: 4000 })
    } catch (err) {
      alertBus.addAlert({
        header: err instanceof Error ? err.message : "Failed to save preferences",
        priority: "high",
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reliquary Editor Preferences</CardTitle>
        <CardDescription>Customize how the inline Reliquary page builder behaves across spaces.</CardDescription>
      </CardHeader>
      <CardContent className="gap-4 flex flex-col">
        {loading ? (
          <div className="py-6 flex justify-center">
            <Spinner size="s" />
          </div>
        ) : (
          <>
            <div className="gap-2 grid grid-cols-1 sm:grid-cols-2">
              <div className="gap-1.5 flex flex-col">
                <Label>Default Edit Sub-Mode</Label>
                <Select
                  value={prefs.defaultEditSubMode}
                  onValueChange={(v) =>
                    setPrefs((p) => ({ ...p, defaultEditSubMode: v as "build" | "interact" }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="build">Build (show raw {"{{ }}"} bindings)</SelectItem>
                    <SelectItem value="interact">Interact (live evaluation)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="gap-1.5 flex flex-col">
                <Label>Inspector Position</Label>
                <Select
                  value={prefs.inspectorSide}
                  onValueChange={(v) =>
                    setPrefs((p) => ({ ...p, inspectorSide: v as "left" | "right" }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="right">Right</SelectItem>
                    <SelectItem value="left">Left</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="gap-1.5 flex flex-col max-w-xs">
              <Label>Default Preview Locale</Label>
              <Select
                value={prefs.defaultLocale}
                onValueChange={(v) => setPrefs((p) => ({ ...p, defaultLocale: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SUPPORTED_LOCALES.map((loc) => (
                    <SelectItem key={loc} value={loc}>
                      {loc}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="gap-3 p-3 flex cursor-pointer items-center justify-between rounded-xl border border-border bg-surface/40">
              <div>
                <div className="text-sm font-medium">Highlight AST Binding Tokens</div>
                <div className="text-xs text-muted-foreground">
                  Show monospace pill styling around literal {"{{ ... }}"} tokens in Build mode.
                </div>
              </div>
              <Switch
                checked={prefs.showBindingBadges}
                onCheckedChange={(checked) =>
                  setPrefs((p) => ({ ...p, showBindingBadges: Boolean(checked) }))
                }
              />
            </label>
            <div className="flex justify-end">
              <Button variant="primary" loading={saving} onClick={() => void handleSave()}>
                Save Preferences
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function ReliquaryLocksSettings() {
  const alertBus = useAlertBus()
  const [loading, setLoading] = React.useState(true)
  const [locks, setLocks] = React.useState<ActiveLockItem[]>([])

  React.useEffect(() => {
    let active = true
    void relSettingsFetch<{ activeLocks: ActiveLockItem[] }>("/reliquary/settings")
      .then((res) => {
        if (active) setLocks(Array.isArray(res.activeLocks) ? res.activeLocks : [])
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const releaseLock = async (lock: ActiveLockItem) => {
    try {
      await relSettingsFetch(`/reliquary/spaces/${lock.spaceSlug}/pages/${lock.pageSlug}/lock`, {
        method: "DELETE",
      })
      setLocks((prev) => prev.filter((item) => item.pageId !== lock.pageId))
      alertBus.addAlert({ header: `Released lock on ${lock.pageTitle}`, priority: "low", duration: 4000 })
    } catch (err) {
      alertBus.addAlert({
        header: err instanceof Error ? err.message : "Failed to release lock",
        priority: "high",
      })
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Active Edit Locks</CardTitle>
        <CardDescription>Release pages currently locked by your editing session.</CardDescription>
      </CardHeader>
      <CardContent className="gap-3 flex flex-col">
        {loading ? (
          <div className="py-6 flex justify-center">
            <Spinner size="s" />
          </div>
        ) : locks.length === 0 ? (
          <p className="text-sm text-muted-foreground">No active page edit locks held by your account.</p>
        ) : (
          locks.map((lock) => (
            <div
              key={lock.pageId}
              className="gap-3 p-3 flex items-center justify-between rounded-xl border border-border bg-surface/40"
            >
              <div className="min-w-0 flex-1">
                <div className="gap-2 flex items-center">
                  <span className="text-sm font-medium truncate">{lock.pageTitle}</span>
                  <Badge variant="outline" size="s">{lock.spaceTitle}</Badge>
                </div>
                {lock.lockExpiresAt && (
                  <p className="text-xs text-muted-foreground">
                    Expires {new Date(lock.lockExpiresAt).toLocaleString()}
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="s"
                startIcon={<IconLockOpen className="size-3.5" aria-hidden="true" />}
                onClick={() => void releaseLock(lock)}
              >
                Unlock
              </Button>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}

function ReliquaryNotificationsSettings() {
  return <AppNotificationsSettings appId={appMeta.id} appName={appMeta.name} />
}

export const settingsTabs: AppSettingsTab[] = [
  {
    id: "general",
    label: "Editor & Defaults",
    icon: <IconSettings className="size-4" aria-hidden="true" />,
    component: ReliquaryGeneralSettings,
  },
  {
    id: "locks",
    label: "Active Locks",
    icon: <IconLock className="size-4" aria-hidden="true" />,
    component: ReliquaryLocksSettings,
  },
  {
    id: "notifications",
    label: "Notifications",
    icon: <IconBell className="size-4" aria-hidden="true" />,
    component: ReliquaryNotificationsSettings,
  },
]

export default settingsTabs

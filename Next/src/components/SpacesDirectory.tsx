"use client"

import * as React from "react"
import { fetchWithAuthRefresh } from "@NamelessLiberty/eleuthia-lib/auth-fetch"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Input,
  Label,
  LazyIcon,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SidebarTrigger,
  Spinner,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useAlertBus,
  IconBook,
  IconBookmark,
  IconBookmarkFilled,
  IconPlus,
  IconSearch,
  IconUpload,
} from "@NamelessLiberty/hephaestus"
import { useEleuthia } from "@NamelessLiberty/eleuthia-lib/react"
import { RELIQUARY_TEMPLATES, validateReliquarySchema } from "@NamelessLiberty/reliquary-lib"

interface SpaceSummary {
  id: string
  slug: string
  title: string
  description: string | null
  icon: string | null
  category: string
  visibility: string
  pageCount: number
  isBookmarked: boolean
  canEdit: boolean
  updatedAt: string
}

async function relFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithAuthRefresh(`/elysia${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "x-target-app": "reliquary",
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers as Record<string, string> | undefined),
    },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`)
  return data as T
}

export function SpacesDirectory() {
  const router = useRouter()
  const { user } = useEleuthia()
  const alertBus = useAlertBus()

  const [spaces, setSpaces] = React.useState<SpaceSummary[]>([])
  const [loading, setLoading] = React.useState(true)
  const [search, setSearch] = React.useState("")
  const [scope, setScope] = React.useState<"all" | "mine" | "bookmarked">("all")

  const [createOpen, setCreateOpen] = React.useState(false)
  const [newTitle, setNewTitle] = React.useState("")
  const [newDesc, setNewDesc] = React.useState("")
  const [newVisibility, setNewVisibility] = React.useState<"PRIVATE" | "AUTHENTICATED" | "PUBLIC">("PRIVATE")
  const [newTemplateId, setNewTemplateId] = React.useState(RELIQUARY_TEMPLATES[0]!.id)
  const [creating, setCreating] = React.useState(false)

  const [importOpen, setImportOpen] = React.useState(false)
  const [importTitle, setImportTitle] = React.useState("")
  const [importJson, setImportJson] = React.useState("")

  const loadSpaces = React.useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams()
      if (search.trim()) qs.set("q", search.trim())
      if (scope !== "all") qs.set("scope", scope)
      const data = await relFetch<{ spaces: SpaceSummary[] }>(`/reliquary/spaces?${qs.toString()}`)
      setSpaces(data.spaces)
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Failed to load spaces", priority: "high", duration: 4000 })
    } finally {
      setLoading(false)
    }
  }, [alertBus, scope, search])

  React.useEffect(() => {
    void loadSpaces()
  }, [loadSpaces])

  const handleCreate = async () => {
    if (!newTitle.trim()) return
    setCreating(true)
    try {
      const tpl = RELIQUARY_TEMPLATES.find((t) => t.id === newTemplateId) ?? RELIQUARY_TEMPLATES[0]!
      const created = await relFetch<{ slug: string; rootPageSlug: string }>("/reliquary/spaces", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim() || undefined,
          visibility: newVisibility,
          initialSchema: tpl.schema,
        }),
      })
      setCreateOpen(false)
      setNewTitle("")
      setNewDesc("")
      router.push(`/spaces/${created.slug}/${created.rootPageSlug}`)
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Failed to create space", priority: "high", duration: 4000 })
    } finally {
      setCreating(false)
    }
  }

  const handleImport = async () => {
    let parsed: unknown
    try {
      parsed = JSON.parse(importJson)
    } catch {
      alertBus.addAlert({ header: "Invalid JSON syntax", priority: "high", duration: 4000 })
      return
    }
    const check = validateReliquarySchema(parsed)
    if (!check.ok) {
      alertBus.addAlert({ header: check.error, priority: "high", duration: 4000 })
      return
    }
    try {
      const created = await relFetch<{ slug: string; rootPageSlug: string }>("/reliquary/spaces", {
        method: "POST",
        body: JSON.stringify({
          title: importTitle.trim() || "Imported Space",
          visibility: "PRIVATE",
          initialSchema: check.schema,
        }),
      })
      setImportOpen(false)
      setImportJson("")
      setImportTitle("")
      router.push(`/spaces/${created.slug}/${created.rootPageSlug}`)
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Import failed", priority: "high", duration: 4000 })
    }
  }

  const toggleBookmark = async (e: React.MouseEvent, slug: string) => {
    e.preventDefault()
    e.stopPropagation()
    try {
      const res = await relFetch<{ bookmarked: boolean }>(`/reliquary/spaces/${slug}/bookmark`, {
        method: "POST",
      })
      setSpaces((prev) =>
        prev.map((s) => (s.slug === slug ? { ...s, isBookmarked: res.bookmarked } : s)),
      )
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Bookmark failed", priority: "high", duration: 4000 })
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="gap-3 px-4 py-3 sticky top-0 z-20 flex flex-wrap items-center justify-between border-b border-border bg-background/85 backdrop-blur-xl">
        <div className="gap-2 flex items-center">
          <SidebarTrigger className="md:hidden" />
          <IconBook className="size-5 text-primary" aria-hidden="true" />
          <h1 className="text-base font-semibold tracking-tight">Reliquary</h1>
        </div>
        <div className="gap-2 flex flex-wrap items-center">
          <div className="relative w-52 sm:w-64">
            <IconSearch className="size-3.5 left-2.5 top-1/2 -translate-y-1/2 absolute text-muted-foreground pointer-events-none" aria-hidden="true" />
            <Input
              size="s"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search spaces…"
              className="ps-8"
            />
          </div>
          <Select value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
            <SelectTrigger size="s" className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Spaces</SelectItem>
              {user && <SelectItem value="mine">My Spaces</SelectItem>}
              {user && <SelectItem value="bookmarked">Bookmarked</SelectItem>}
            </SelectContent>
          </Select>
          {user && (
            <>
              <Button
                type="button"
                variant="outline"
                size="s"
                startIcon={<IconUpload className="size-3.5" aria-hidden="true" />}
                onClick={() => setImportOpen(true)}
              >
                Import
              </Button>
              <Button
                type="button"
                variant="primary"
                size="s"
                startIcon={<IconPlus className="size-3.5" aria-hidden="true" />}
                onClick={() => setCreateOpen(true)}
              >
                New Space
              </Button>
            </>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl p-4 sm:p-6 md:p-8 flex-1">
        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <Spinner />
          </div>
        ) : spaces.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No spaces yet</EmptyTitle>
              <EmptyDescription>
                Create your first interactive Reliquary space to build pages using every Hephaestus and NamelessLiberty component.
              </EmptyDescription>
            </EmptyHeader>
            {user && (
              <Button variant="primary" onClick={() => setCreateOpen(true)} startIcon={<IconPlus className="size-4" aria-hidden="true" />}>
                Create Space
              </Button>
            )}
          </Empty>
        ) : (
          <div className="gap-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {spaces.map((space) => (
              <Link key={space.id} href={`/spaces/${space.slug}`} className="group block">
                <Card className="h-full transition-colors group-hover:border-primary/45">
                  <CardHeader>
                    <div className="flex items-start justify-between gap-2">
                      <div className="gap-2.5 flex min-w-0 items-center">
                        <div className="size-9 rounded-xl flex shrink-0 items-center justify-center border border-border bg-surface/60">
                          <LazyIcon name={space.icon || "IconBook"} className="size-4 text-primary" aria-hidden="true" />
                        </div>
                        <CardTitle className="truncate">{space.title}</CardTitle>
                      </div>
                      {user && (
                        <Tooltip>
                          <TooltipTrigger>
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              iconOnly
                              onClick={(e) => void toggleBookmark(e, space.slug)}
                              aria-label={space.isBookmarked ? "Remove bookmark" : "Bookmark space"}
                            >
                              {space.isBookmarked ? (
                                <IconBookmarkFilled className="size-4 text-primary" aria-hidden="true" />
                              ) : (
                                <IconBookmark className="size-4 text-muted-foreground" aria-hidden="true" />
                              )}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{space.isBookmarked ? "Remove bookmark" : "Bookmark space"}</TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                    <CardDescription className="line-clamp-2">
                      {space.description || "Interactive Reliquary workspace"}
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="gap-2 flex items-center justify-between text-xs text-muted-foreground">
                      <span>{space.pageCount} {space.pageCount === 1 ? "page" : "pages"}</span>
                      <Badge variant="outline" size="s">
                        {space.visibility}
                      </Badge>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </main>

      {/* Create Space Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create New Space</DialogTitle>
            <DialogDescription>
              Start a book or interactive app workspace from a validated v2 template.
            </DialogDescription>
          </DialogHeader>
          <div className="gap-3 flex flex-col">
            <div className="gap-1 flex flex-col">
              <Label>Title</Label>
              <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Service Runbook" />
            </div>
            <div className="gap-1 flex flex-col">
              <Label>Description</Label>
              <Textarea value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Optional description…" />
            </div>
            <div className="gap-2 grid grid-cols-2">
              <div className="gap-1 flex flex-col">
                <Label>Visibility</Label>
                <Select value={newVisibility} onValueChange={(v) => setNewVisibility(v as typeof newVisibility)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PRIVATE">Private</SelectItem>
                    <SelectItem value="AUTHENTICATED">Signed-in Users</SelectItem>
                    <SelectItem value="PUBLIC">Public</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="gap-1 flex flex-col">
                <Label>Starter Template</Label>
                <Select value={newTemplateId} onValueChange={setNewTemplateId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RELIQUARY_TEMPLATES.map((tpl) => (
                      <SelectItem key={tpl.id} value={tpl.id}>
                        {tpl.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={creating} onClick={() => void handleCreate()}>
              Create Space
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* JSON Import Dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent size="l">
          <DialogHeader>
            <DialogTitle>Import Schema JSON</DialogTitle>
            <DialogDescription>
              Paste a Reliquary v1 or v2 JSON schema. Expressions and API rules are validated on both client and server.
            </DialogDescription>
          </DialogHeader>
          <div className="gap-3 flex flex-col">
            <div className="gap-1 flex flex-col">
              <Label>Space Title</Label>
              <Input value={importTitle} onChange={(e) => setImportTitle(e.target.value)} placeholder="Imported Page" />
            </div>
            <Textarea
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              className="h-72 font-mono text-xs"
              placeholder='{ "version": 2, "root": { ... } }'
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void handleImport()}>
              Validate &amp; Import
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

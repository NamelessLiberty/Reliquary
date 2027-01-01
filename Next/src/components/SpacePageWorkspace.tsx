"use client"

import * as React from "react"
import { fetchWithAuthRefresh } from "@NamelessLiberty/eleuthia-lib/auth-fetch"
import { useRouter } from "next/navigation"
import {
  Alert,
  AlertBody,
  AlertHeader,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SidebarTrigger,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useAlertBus,
  IconArrowDown,
  IconArrowLeft,
  IconArrowUp,
  IconFolderPlus,
  IconHistory,
  IconPlus,
  IconRestore,
  IconTrash,
  IconUsers,
} from "@NamelessLiberty/hephaestus"
import { Reliquary, type ReliquarySchema } from "@NamelessLiberty/reliquary-lib"
import { ALL_APP_PROVIDERS, ALL_LIB_LOADERS } from "../config/all-lib-loaders"
import { notifyReliquarySidebarRefresh, type SidebarTreeEntry } from "./ReliquarySidebarSync"

const SAVED_ALERT_DURATION_MS = 4000

interface SpaceDetail {
  id: string
  slug: string
  title: string
  visibility: "PUBLIC" | "AUTHENTICATED" | "PRIVATE"
  sidebarTree?: SidebarTreeEntry[]
  canEdit: boolean
  canManage: boolean
  pages: Array<{ id: string; slug: string; title: string; icon: string | null; version: number }>
  collaborators: Array<{ id: string; userId: string; role: "VIEWER" | "EDITOR" | "ADMIN" }>
}

interface PageDetail {
  id: string
  spaceSlug: string
  spaceTitle: string
  slug: string
  title: string
  schema: ReliquarySchema
  version: number
  canEdit: boolean
  canManage: boolean
  lock: {
    locked: boolean
    lockedByUserId: string | null
    lockExpiresAt: string | null
    isOwnedByCurrentUser: boolean
  }
}

interface SnapshotItem {
  id: string
  version: number
  label: string | null
  createdAt: string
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

function getSections(tree: SidebarTreeEntry[]): SidebarTreeEntry[] {
  return tree.filter((entry) => entry.kind === "section")
}

function findPageSectionId(tree: SidebarTreeEntry[], pageSlug: string): string {
  for (const entry of tree) {
    if (entry.kind === "section" && entry.children?.some((c) => c.slug === pageSlug)) {
      return entry.id
    }
  }
  return "__default__"
}

export function SpacePageWorkspace({ spaceSlug, pageSlug }: { spaceSlug: string; pageSlug?: string }) {
  const router = useRouter()
  const alertBus = useAlertBus()

  const [space, setSpace] = React.useState<SpaceDetail | null>(null)
  const [page, setPage] = React.useState<PageDetail | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const [newPageOpen, setNewPageOpen] = React.useState(false)
  const [newPageTitle, setNewPageTitle] = React.useState("")
  const [newPageSection, setNewPageSection] = React.useState("__default__")

  const [sectionsOpen, setSectionsOpen] = React.useState(false)
  const [draftTree, setDraftTree] = React.useState<SidebarTreeEntry[]>([])
  const [newSectionTitle, setNewSectionTitle] = React.useState("")
  const [savingTree, setSavingTree] = React.useState(false)

  const [historyOpen, setHistoryOpen] = React.useState(false)
  const [snapshots, setSnapshots] = React.useState<SnapshotItem[]>([])
  const [collabOpen, setCollabOpen] = React.useState(false)
  const [collabUserId, setCollabUserId] = React.useState("")
  const [collabRole, setCollabRole] = React.useState<"VIEWER" | "EDITOR" | "ADMIN">("EDITOR")

  const loadWorkspace = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const sp = await relFetch<SpaceDetail>(`/reliquary/spaces/${spaceSlug}`)
      setSpace(sp)
      setDraftTree(Array.isArray(sp.sidebarTree) ? sp.sidebarTree : [])
      const targetPageSlug = pageSlug || sp.pages[0]?.slug
      if (targetPageSlug) {
        const pg = await relFetch<PageDetail>(`/reliquary/spaces/${sp.slug}/pages/${targetPageSlug}`)
        setPage(pg)
      } else {
        setPage(null)
      }
      notifyReliquarySidebarRefresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load space")
    } finally {
      setLoading(false)
    }
  }, [pageSlug, spaceSlug])

  React.useEffect(() => {
    void loadWorkspace()
  }, [loadWorkspace])

  const handleAcquireLock = async (): Promise<boolean> => {
    if (!page) return false
    try {
      await relFetch(`/reliquary/spaces/${page.spaceSlug}/pages/${page.slug}/lock`, { method: "POST" })
      return true
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Could not lock page", priority: "high", duration: SAVED_ALERT_DURATION_MS })
      return false
    }
  }

  const handleReleaseLock = async () => {
    if (!page) return
    await relFetch(`/reliquary/spaces/${page.spaceSlug}/pages/${page.slug}/lock`, { method: "DELETE" }).catch(() => {})
  }

  const handleLockHeartbeat = async () => {
    if (!page) return
    try {
      await relFetch(`/reliquary/spaces/${page.spaceSlug}/pages/${page.slug}/lock`, { method: "POST" })
    } catch (err) {
      alertBus.addAlert({
        header: err instanceof Error ? err.message : "Edit lock expired or lost",
        priority: "high",
        duration: SAVED_ALERT_DURATION_MS,
      })
    }
  }

  const handleSaveSchema = async (nextSchema: ReliquarySchema): Promise<boolean> => {
    if (!page) return false
    try {
      const res = await relFetch<{ ok: boolean; version: number }>(
        `/reliquary/spaces/${page.spaceSlug}/pages/${page.slug}`,
        {
          method: "PUT",
          body: JSON.stringify({ schema: nextSchema }),
        },
      )
      setPage((prev) => (prev ? { ...prev, schema: nextSchema, version: res.version } : prev))
      alertBus.addAlert({ header: `Saved v${res.version}`, priority: "low", duration: SAVED_ALERT_DURATION_MS })
      return true
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Failed to save page", priority: "high", duration: SAVED_ALERT_DURATION_MS })
      return false
    }
  }

  const handleCreatePage = async () => {
    if (!space || !newPageTitle.trim()) return
    try {
      const created = await relFetch<{ id: string; slug: string; title: string }>(
        `/reliquary/spaces/${space.slug}/pages`,
        {
          method: "POST",
          body: JSON.stringify({ title: newPageTitle.trim() }),
        },
      )

      // Place inside chosen custom section if selected
      if (newPageSection !== "__default__" && space.canManage) {
        const currentSp = await relFetch<SpaceDetail>(`/reliquary/spaces/${space.slug}`)
        const baseTree = Array.isArray(currentSp.sidebarTree) ? currentSp.sidebarTree : []
        const stripped = baseTree.filter((e) => e.slug !== created.slug)
        const updatedTree = stripped.map((e) => {
          if (e.kind === "section" && e.id === newPageSection) {
            return {
              ...e,
              children: [
                ...(e.children ?? []),
                {
                  id: created.id,
                  kind: "page" as const,
                  slug: created.slug,
                  title: created.title,
                  icon: "IconFileText",
                  pageId: created.id,
                },
              ],
            }
          }
          return e
        })
        await relFetch(`/reliquary/spaces/${space.slug}`, {
          method: "PATCH",
          body: JSON.stringify({ sidebarTree: updatedTree }),
        })
      }

      setNewPageOpen(false)
      setNewPageTitle("")
      setNewPageSection("__default__")
      notifyReliquarySidebarRefresh()
      alertBus.addAlert({ header: `Created page "${created.title}"`, priority: "low", duration: SAVED_ALERT_DURATION_MS })
      router.push(`/spaces/${space.slug}/${created.slug}`)
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Failed to create page", priority: "high", duration: SAVED_ALERT_DURATION_MS })
    }
  }

  const openSectionsDialog = () => {
    if (!space) return
    setDraftTree(structuredClone(Array.isArray(space.sidebarTree) ? space.sidebarTree : []))
    setNewSectionTitle("")
    setSectionsOpen(true)
  }

  const handleAddSection = () => {
    const title = newSectionTitle.trim()
    if (!title) return
    setDraftTree((prev) => [
      ...prev,
      {
        id: `sec_${crypto.randomUUID().slice(0, 8)}`,
        kind: "section",
        title,
        children: [],
      },
    ])
    setNewSectionTitle("")
  }

  const handleRenameSection = (secId: string, title: string) => {
    setDraftTree((prev) => prev.map((e) => (e.id === secId ? { ...e, title } : e)))
  }

  const handleDeleteSection = (secId: string) => {
    setDraftTree((prev) => {
      const target = prev.find((e) => e.id === secId)
      const rescued = target?.children ?? []
      return [...prev.filter((e) => e.id !== secId), ...rescued]
    })
  }

  const handleMoveSection = (secId: string, dir: -1 | 1) => {
    setDraftTree((prev) => {
      const sections = prev.filter((e) => e.kind === "section")
      const rest = prev.filter((e) => e.kind !== "section")
      const idx = sections.findIndex((s) => s.id === secId)
      const swap = idx + dir
      if (idx < 0 || swap < 0 || swap >= sections.length) return prev
      const next = [...sections]
      const tmp = next[idx]!
      next[idx] = next[swap]!
      next[swap] = tmp
      return [...next, ...rest]
    })
  }

  const handleAssignPageSection = (pageItem: SpaceDetail["pages"][number], targetSectionId: string) => {
    setDraftTree((prev) => {
      // Remove page from all sections and root list
      const cleaned = prev
        .filter((e) => !(e.kind !== "section" && e.slug === pageItem.slug))
        .map((e) =>
          e.kind === "section"
            ? { ...e, children: (e.children ?? []).filter((c) => c.slug !== pageItem.slug) }
            : e,
        )

      const pageEntry: SidebarTreeEntry = {
        id: pageItem.id,
        kind: "page",
        slug: pageItem.slug,
        title: pageItem.title,
        icon: pageItem.icon ?? "IconFileText",
        pageId: pageItem.id,
      }

      if (targetSectionId === "__default__") {
        return [...cleaned, pageEntry]
      }
      return cleaned.map((e) =>
        e.kind === "section" && e.id === targetSectionId
          ? { ...e, children: [...(e.children ?? []), pageEntry] }
          : e,
      )
    })
  }

  const handleSaveSidebarTree = async () => {
    if (!space) return
    setSavingTree(true)
    try {
      await relFetch(`/reliquary/spaces/${space.slug}`, {
        method: "PATCH",
        body: JSON.stringify({ sidebarTree: draftTree }),
      })
      setSpace((prev) => (prev ? { ...prev, sidebarTree: draftTree } : prev))
      setSectionsOpen(false)
      notifyReliquarySidebarRefresh()
      alertBus.addAlert({ header: "Sidebar sections saved", priority: "low", duration: SAVED_ALERT_DURATION_MS })
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Failed to save sections", priority: "high", duration: SAVED_ALERT_DURATION_MS })
    } finally {
      setSavingTree(false)
    }
  }

  const openHistory = async () => {
    if (!page) return
    setHistoryOpen(true)
    try {
      const data = await relFetch<{ snapshots: SnapshotItem[] }>(
        `/reliquary/spaces/${page.spaceSlug}/pages/${page.slug}/snapshots`,
      )
      setSnapshots(data.snapshots)
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Failed to load history", priority: "high", duration: SAVED_ALERT_DURATION_MS })
    }
  }

  const restoreSnapshot = async (snapshotId: string) => {
    if (!page) return
    try {
      const res = await relFetch<{ version: number; schema: ReliquarySchema }>(
        `/reliquary/spaces/${page.spaceSlug}/pages/${page.slug}/snapshots/${snapshotId}/restore`,
        { method: "POST" },
      )
      setPage((prev) => (prev ? { ...prev, schema: res.schema, version: res.version } : prev))
      setHistoryOpen(false)
      alertBus.addAlert({ header: `Restored to v${res.version}`, priority: "low", duration: SAVED_ALERT_DURATION_MS })
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Restore failed", priority: "high", duration: SAVED_ALERT_DURATION_MS })
    }
  }

  const addCollaborator = async () => {
    if (!space || !collabUserId.trim()) return
    try {
      await relFetch(`/reliquary/spaces/${space.slug}/members`, {
        method: "POST",
        body: JSON.stringify({ userId: collabUserId.trim(), role: collabRole }),
      })
      setCollabUserId("")
      await loadWorkspace()
      alertBus.addAlert({ header: "Collaborator updated", priority: "low", duration: SAVED_ALERT_DURATION_MS })
    } catch (err) {
      alertBus.addAlert({ header: err instanceof Error ? err.message : "Failed to update collaborator", priority: "high", duration: SAVED_ALERT_DURATION_MS })
    }
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Spinner />
      </div>
    )
  }

  if (error || !space || !page) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <Alert priority="high">
          <AlertHeader>Unable to load page</AlertHeader>
          <AlertBody>{error || "Space or page not found."}</AlertBody>
        </Alert>
        <Button href="/" variant="outline" className="mt-4" startIcon={<IconArrowLeft className="size-4" aria-hidden="true" />}>
          Back to Spaces
        </Button>
      </div>
    )
  }

  const lockedByOther = page.lock.locked && !page.lock.isOwnedByCurrentUser
  const draftSections = getSections(draftTree)
  const existingSections = getSections(Array.isArray(space.sidebarTree) ? space.sidebarTree : [])

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <Reliquary
        schema={page.schema}
        pageKey={`${space.slug}:${page.slug}`}
        canEdit={page.canEdit}
        editDisabled={lockedByOther}
        editDisabledReason={lockedByOther ? "Locked by another editor" : undefined}
        libLoaders={ALL_LIB_LOADERS}
        providerRegistry={ALL_APP_PROVIDERS}
        beforeEdit={handleAcquireLock}
        onEditHeartbeat={handleLockHeartbeat}
        editHeartbeatIntervalMs={60_000}
        onSaveSchema={handleSaveSchema}
        onCancelEdit={() => void handleReleaseLock()}
        onNavigate={(href, ext) => {
          if (ext) window.open(href, "_blank", "noopener,noreferrer")
          else router.push(href)
        }}
        toolbarLeading={<SidebarTrigger className="md:hidden" />}
        toolbarTrailing={
          <div className="gap-1 flex items-center">
            {page.canEdit && (
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    iconOnly
                    onClick={() => setNewPageOpen(true)}
                    aria-label="New page in space"
                  >
                    <IconPlus className="size-4" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>New Page</TooltipContent>
              </Tooltip>
            )}
            {space.canManage && (
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    iconOnly
                    onClick={openSectionsDialog}
                    aria-label="Manage sidebar sections"
                  >
                    <IconFolderPlus className="size-4" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Sidebar Sections</TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  iconOnly
                  onClick={() => void openHistory()}
                  aria-label="Version history"
                >
                  <IconHistory className="size-4" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Version History</TooltipContent>
            </Tooltip>
            {space.canManage && (
              <Tooltip>
                <TooltipTrigger>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    iconOnly
                    onClick={() => setCollabOpen(true)}
                    aria-label="Collaborators and visibility"
                  >
                    <IconUsers className="size-4" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Collaborators &amp; Access</TooltipContent>
              </Tooltip>
            )}
          </div>
        }
      />

      {/* New Page Dialog */}
      <Dialog open={newPageOpen} onOpenChange={setNewPageOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Page in {space.title}</DialogTitle>
            <DialogDescription>Add another interactive page and assign it to a sidebar section.</DialogDescription>
          </DialogHeader>
          <div className="gap-3 flex flex-col">
            <div className="gap-1 flex flex-col">
              <Label>Page Title</Label>
              <Input value={newPageTitle} onChange={(e) => setNewPageTitle(e.target.value)} placeholder="API Reference" />
            </div>
            {existingSections.length > 0 && space.canManage && (
              <div className="gap-1 flex flex-col">
                <Label>Sidebar Section</Label>
                <Select value={newPageSection} onValueChange={setNewPageSection}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__">Pages (default)</SelectItem>
                    {existingSections.map((sec) => (
                      <SelectItem key={sec.id} value={sec.id}>
                        {sec.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewPageOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleCreatePage()}>Create Page</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage Custom Sidebar Sections Dialog */}
      <Dialog open={sectionsOpen} onOpenChange={setSectionsOpen}>
        <DialogContent size="l">
          <DialogHeader>
            <DialogTitle>Sidebar Sections &amp; Page Organization</DialogTitle>
            <DialogDescription>
              Create custom sections for the sidebar and assign pages to them.
            </DialogDescription>
          </DialogHeader>
          <div className="gap-4 flex flex-col max-h-[60vh] overflow-y-auto overscroll-contain">
            <div className="gap-2 flex items-center">
              <Input
                value={newSectionTitle}
                onChange={(e) => setNewSectionTitle(e.target.value)}
                placeholder="New section name (e.g. Guides, API, Components)"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    handleAddSection()
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                startIcon={<IconPlus className="size-3.5" aria-hidden="true" />}
                onClick={handleAddSection}
              >
                Add Section
              </Button>
            </div>

            <div className="gap-2 flex flex-col">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Custom Sections ({draftSections.length})
              </span>
              {draftSections.length === 0 && (
                <p className="text-xs text-muted-foreground">No custom sections yet.</p>
              )}
              {draftSections.map((sec, idx) => (
                <div key={sec.id} className="gap-1.5 p-2 flex items-center rounded-xl border border-border bg-surface/40">
                  <Input
                    size="s"
                    value={sec.title}
                    onChange={(e) => handleRenameSection(sec.id, e.target.value)}
                    className="flex-1"
                  />
                  <Tooltip>
                    <TooltipTrigger>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        iconOnly
                        disabled={idx === 0}
                        onClick={() => handleMoveSection(sec.id, -1)}
                        aria-label="Move section up"
                      >
                        <IconArrowUp className="size-3.5" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Move Up</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        iconOnly
                        disabled={idx === draftSections.length - 1}
                        onClick={() => handleMoveSection(sec.id, 1)}
                        aria-label="Move section down"
                      >
                        <IconArrowDown className="size-3.5" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Move Down</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        iconOnly
                        onClick={() => handleDeleteSection(sec.id)}
                        aria-label="Delete section"
                      >
                        <IconTrash className="size-3.5 text-destructive" aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Delete Section</TooltipContent>
                  </Tooltip>
                </div>
              ))}
            </div>

            <div className="gap-2 flex flex-col">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Assign Pages to Sections
              </span>
              {space.pages.map((pg) => (
                <div key={pg.id} className="gap-2 p-2 flex items-center justify-between rounded-xl border border-border bg-surface/40">
                  <span className="text-sm font-medium truncate">{pg.title}</span>
                  <Select
                    value={findPageSectionId(draftTree, pg.slug)}
                    onValueChange={(secId) => handleAssignPageSection(pg, secId)}
                  >
                    <SelectTrigger size="s" className="w-44 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default__">Pages (default)</SelectItem>
                      {draftSections.map((sec) => (
                        <SelectItem key={sec.id} value={sec.id}>
                          {sec.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSectionsOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={savingTree} onClick={() => void handleSaveSidebarTree()}>
              Save Sidebar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Version History Dialog */}
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Version History</DialogTitle>
            <DialogDescription>Restore a previous snapshot of {page.title}.</DialogDescription>
          </DialogHeader>
          <div className="gap-2 flex flex-col max-h-80 overflow-y-auto overscroll-contain">
            {snapshots.length === 0 && (
              <p className="text-xs text-muted-foreground">No previous snapshots yet.</p>
            )}
            {snapshots.map((s) => (
              <div key={s.id} className="p-2.5 flex items-center justify-between rounded-xl border border-border bg-surface/40">
                <div>
                  <div className="text-sm font-medium">v{s.version} {s.label ? `· ${s.label}` : ""}</div>
                  <div className="text-xs text-muted-foreground">{new Date(s.createdAt).toLocaleString()}</div>
                </div>
                {page.canEdit && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    startIcon={<IconRestore className="size-3.5" aria-hidden="true" />}
                    onClick={() => void restoreSnapshot(s.id)}
                  >
                    Restore
                  </Button>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Collaborators Dialog */}
      <Dialog open={collabOpen} onOpenChange={setCollabOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Collaborators &amp; Access</DialogTitle>
            <DialogDescription>Manage who can view or edit {space.title}.</DialogDescription>
          </DialogHeader>
          <div className="gap-3 flex flex-col">
            <div className="gap-2 flex items-end">
              <div className="gap-1 flex-1 flex flex-col">
                <Label>User ID</Label>
                <Input value={collabUserId} onChange={(e) => setCollabUserId(e.target.value)} placeholder="eleuthia user id" />
              </div>
              <Select value={collabRole} onValueChange={(v) => setCollabRole(v as typeof collabRole)}>
                <SelectTrigger className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="VIEWER">Viewer</SelectItem>
                  <SelectItem value="EDITOR">Editor</SelectItem>
                  <SelectItem value="ADMIN">Admin</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="primary" onClick={() => void addCollaborator()}>Add</Button>
            </div>
            <div className="gap-1.5 flex flex-col">
              {space.collaborators.map((m) => (
                <div key={m.id} className="px-3 py-2 flex items-center justify-between rounded-lg border border-border bg-surface/40 text-xs">
                  <span className="font-mono truncate">{m.userId}</span>
                  <Badge variant="secondary" size="s">{m.role}</Badge>
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

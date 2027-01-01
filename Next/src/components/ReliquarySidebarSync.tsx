"use client"

import * as React from "react"
import { fetchWithAuthRefresh } from "@NamelessLiberty/eleuthia-lib/auth-fetch"
import { usePathname } from "next/navigation"
import {
  IconBook,
  IconBookmarkFilled,
  IconFileText,
  LazyIcon,
  useAppSidebar,
  type AppSidebarConfig,
  type SidebarItemChild,
} from "@NamelessLiberty/hephaestus"

export const RELIQUARY_SIDEBAR_EVENT = "reliquary:sidebar-refresh"

export function notifyReliquarySidebarRefresh() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(RELIQUARY_SIDEBAR_EVENT))
  }
}

export interface SidebarTreeEntry {
  id: string
  kind?: "section" | "page"
  title: string
  slug?: string
  icon?: string | null
  pageId?: string
  children?: SidebarTreeEntry[]
}

interface SpaceItem {
  id: string
  slug: string
  title: string
  icon: string | null
  isBookmarked: boolean
}

interface ActiveSpaceResponse {
  id: string
  slug: string
  title: string
  sidebarTree?: SidebarTreeEntry[]
  pages: Array<{
    id: string
    slug: string
    title: string
    icon: string | null
  }>
}

function buildSectionItems(
  spaceSlug: string,
  entries: SidebarTreeEntry[],
  pagesBySlug: Map<string, { id: string; slug: string; title: string; icon: string | null }>,
  placedSlugs: Set<string>,
): SidebarItemChild[] {
  const result: SidebarItemChild[] = []
  for (const entry of entries) {
    if (entry.kind === "section") continue
    const page = entry.slug ? pagesBySlug.get(entry.slug) : undefined
    if (!page && !entry.slug) continue
    const slug = page?.slug ?? entry.slug!
    placedSlugs.add(slug)
    const iconName = page?.icon ?? entry.icon ?? "IconFileText"
    const nested: SidebarItemChild[] =
      entry.children && entry.children.length > 0
        ? buildSectionItems(spaceSlug, entry.children, pagesBySlug, placedSlugs)
        : []
    result.push({
      dataKey: `pg-${page?.id ?? entry.id}`,
      label: page?.title ?? entry.title,
      href: `/spaces/${spaceSlug}/${slug}`,
      icon: <LazyIcon name={iconName} className="size-4" aria-hidden="true" />,
      ...(nested.length > 0 ? { children: nested } : {}),
    })
  }
  return result
}

export function ReliquarySidebarSync() {
  const pathname = usePathname()
  const { setSidebarConfig } = useAppSidebar()
  const [spaces, setSpaces] = React.useState<SpaceItem[]>([])
  const [activeSpace, setActiveSpace] = React.useState<ActiveSpaceResponse | null>(null)
  const [refreshTick, setRefreshTick] = React.useState(0)

  const activeSpaceSlug = React.useMemo(() => {
    const match = pathname?.match(/^\/spaces\/([^/]+)/)
    return match ? decodeURIComponent(match[1]!) : null
  }, [pathname])

  React.useEffect(() => {
    const handler = () => setRefreshTick((n) => n + 1)
    window.addEventListener(RELIQUARY_SIDEBAR_EVENT, handler)
    return () => window.removeEventListener(RELIQUARY_SIDEBAR_EVENT, handler)
  }, [])

  React.useEffect(() => {
    let cancelled = false
    void fetchWithAuthRefresh("/elysia/reliquary/spaces", {
      credentials: "include",
      headers: { "x-target-app": "reliquary" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { spaces?: SpaceItem[] } | null) => {
        if (!cancelled && Array.isArray(data?.spaces)) {
          setSpaces(data.spaces)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [refreshTick])

  React.useEffect(() => {
    if (!activeSpaceSlug) {
      setActiveSpace(null)
      return
    }
    let cancelled = false
    void fetchWithAuthRefresh(`/elysia/reliquary/spaces/${encodeURIComponent(activeSpaceSlug)}`, {
      credentials: "include",
      headers: { "x-target-app": "reliquary" },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ActiveSpaceResponse | null) => {
        if (!cancelled && data?.slug) {
          setActiveSpace(data)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [activeSpaceSlug, refreshTick])

  React.useEffect(() => {
    const config: AppSidebarConfig = [
      {
        dataKey: "workspace-section",
        section: "Workspace",
        items: [
          {
            dataKey: "reliquary-home",
            label: "All Spaces",
            href: "/",
            icon: <IconBook className="size-4" aria-hidden="true" />,
          },
        ],
      },
    ]

    if (activeSpace) {
      const pagesBySlug = new Map(activeSpace.pages.map((p) => [p.slug, p]))
      const placedSlugs = new Set<string>()
      const tree = Array.isArray(activeSpace.sidebarTree) ? activeSpace.sidebarTree : []

      // Custom sections first
      const customSections = tree.filter((e) => e.kind === "section")
      const loosePages = tree.filter((e) => e.kind !== "section")

      const looseItems = buildSectionItems(activeSpace.slug, loosePages, pagesBySlug, placedSlugs)

      for (const sec of customSections) {
        const items = buildSectionItems(activeSpace.slug, sec.children ?? [], pagesBySlug, placedSlugs)
        config.push({
          dataKey: `sec-${sec.id}`,
          section: sec.title,
          items,
        })
      }

      // Any pages not yet assigned to a custom section
      const unplaced = activeSpace.pages
        .filter((p) => !placedSlugs.has(p.slug))
        .map((p) => ({
          dataKey: `pg-${p.id}`,
          label: p.title,
          href: `/spaces/${activeSpace.slug}/${p.slug}`,
          icon: p.icon ? (
            <LazyIcon name={p.icon} className="size-4" aria-hidden="true" />
          ) : (
            <IconFileText className="size-4" aria-hidden="true" />
          ),
        }))

      const defaultItems = [...looseItems, ...unplaced]
      if (defaultItems.length > 0) {
        config.push({
          dataKey: `space-pages-${activeSpace.id}`,
          section: customSections.length > 0 ? "Pages" : activeSpace.title,
          items: defaultItems,
        })
      }
    } else {
      const bookmarked = spaces.filter((s) => s.isBookmarked)
      if (bookmarked.length > 0) {
        config.push({
          dataKey: "bookmarks-section",
          section: "Bookmarks",
          items: bookmarked.map((s) => ({
            dataKey: `bm-${s.id}`,
            label: s.title,
            href: `/spaces/${s.slug}`,
            icon: s.icon ? (
              <LazyIcon name={s.icon} className="size-4" aria-hidden="true" />
            ) : (
              <IconBookmarkFilled className="size-4 text-primary" aria-hidden="true" />
            ),
          })),
        })
      }
      if (spaces.length > 0) {
        config.push({
          dataKey: "spaces-section",
          section: "Spaces",
          items: spaces.slice(0, 20).map((s) => ({
            dataKey: `sp-${s.id}`,
            label: s.title,
            href: `/spaces/${s.slug}`,
            icon: s.icon ? (
              <LazyIcon name={s.icon} className="size-4" aria-hidden="true" />
            ) : (
              <IconFileText className="size-4" aria-hidden="true" />
            ),
          })),
        })
      }
    }

    setSidebarConfig(config)
  }, [activeSpace, setSidebarConfig, spaces])

  return null
}

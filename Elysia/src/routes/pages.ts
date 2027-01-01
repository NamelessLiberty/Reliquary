import { Elysia, t } from "elysia"
import {
    LOCK_TTL_MS,
    MAX_SNAPSHOTS_PER_PAGE,
    SNAPSHOT_MAX_AGE_MS,
    formatLockStatus,
    getSpaceAccess,
    slugify,
} from "../libs/access.ts"
import { db } from "../libs/prisma/db.ts"
import { validateSchemaOnServer } from "../libs/schema-validator.ts"
import { sessionPlugin } from "../libs/session.ts"

const BLANK_PAGE_SCHEMA = {
    version: 2,
    meta: { title: "New Page", icon: "IconFileText" },
    config: { enabledProviders: [], showProviderComponents: false, maxWidth: "xl", padding: "page" },
    state: [],
    queries: [],
    i18n: { defaultLocale: "en", enabledLocales: ["en"], messages: { en: {} } },
    root: {
        id: "root",
        type: "Stack",
        props: { direction: "column", gap: "l" },
        children: [
            { id: "h1", type: "Header", props: { size: "l" }, children: ["New Interactive Page"] },
            { id: "p1", type: "Text", props: { variant: "muted" }, children: ["Toggle Edit Mode to start adding components."] },
        ],
    },
}

async function pruneSnapshots(pageId: string) {
    const cutoffMs = Date.now() - SNAPSHOT_MAX_AGE_MS
    const snaps = await db.orm.reliquary_page_snapshots.where({ pageId }).all()
    const expired = snaps.filter((s) => s.createdAt.getTime() < cutoffMs)
    const remaining = snaps
        .filter((s) => s.createdAt.getTime() >= cutoffMs)
        .sort((a, b) => a.version - b.version)
    const overflow =
        remaining.length > MAX_SNAPSHOTS_PER_PAGE
            ? remaining.slice(0, remaining.length - MAX_SNAPSHOTS_PER_PAGE)
            : []
    const toDelete = [...expired, ...overflow]
    for (const s of toDelete) {
        await db.orm.reliquary_page_snapshots.where({ id: s.id }).deleteAndCount()
    }
    return remaining.slice(overflow.length)
}

async function resolveSpaceAndPage(spaceRef: string, pageRef: string) {
    const space =
        (await db.orm.reliquary_spaces.where({ slug: spaceRef }).first()) ??
        (await db.orm.reliquary_spaces.where({ id: spaceRef }).first())
    if (!space) return { space: null, page: null }
    const page =
        (await db.orm.reliquary_pages.where({ spaceId: space.id, slug: pageRef }).first()) ??
        (await db.orm.reliquary_pages.where({ spaceId: space.id, id: pageRef }).first())
    return { space, page }
}

export const pagesRoutes = new Elysia({
    name: "reliquary-pages-routes",
    prefix: "/reliquary/spaces/:spaceRef/pages",
})
    .use(sessionPlugin)
    .post(
        "/",
        {
            body: t.Object({
                title: t.String({ minLength: 1, maxLength: 160 }),
                slug: t.Optional(t.String({ maxLength: 80 })),
                icon: t.Optional(t.String({ maxLength: 64 })),
                schema: t.Optional(t.Any()),
            }),
            detail: { summary: "Create a new page inside a space", tags: ["Reliquary Pages"] },
        },
        async ({ user, params, body, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const space =
                (await db.orm.reliquary_spaces.where({ slug: params.spaceRef }).first()) ??
                (await db.orm.reliquary_spaces.where({ id: params.spaceRef }).first())
            if (!space) return status(404, { error: "Space not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canEdit) return status(403, { error: "Forbidden" })

            const schemaToStore = body.schema ?? BLANK_PAGE_SCHEMA
            const check = validateSchemaOnServer(schemaToStore)
            if (!check.ok) return status(400, { error: check.error })

            const baseSlug = slugify(body.slug || body.title)
            let finalSlug = baseSlug
            const clash = await db.orm.reliquary_pages
                .where({ spaceId: space.id, slug: finalSlug })
                .first()
            if (clash) finalSlug = `${baseSlug}-${crypto.randomUUID().slice(0, 6)}`

            const id = crypto.randomUUID()
            const now = new Date()
            await db.orm.reliquary_pages.create({
                id,
                spaceId: space.id,
                slug: finalSlug,
                title: body.title.trim(),
                icon: body.icon ?? "IconFileText",
                schema: schemaToStore,
                version: 1,
                createdByUserId: user.id,
                updatedByUserId: user.id,
                lockedByUserId: null,
                lockExpiresAt: null,
                createdAt: now,
                updatedAt: now,
            })

            // Append to sidebar tree
            const tree = Array.isArray(space.sidebarTree) ? [...space.sidebarTree] : []
            tree.push({ id, slug: finalSlug, title: body.title.trim(), icon: body.icon ?? "IconFileText", pageId: id, children: [] })
            await db.orm.reliquary_spaces.where({ id: space.id }).updateFirst({
                sidebarTree: tree as any,
                updatedAt: now,
            })

            return status(201, { id, slug: finalSlug, title: body.title.trim(), version: 1 })
        },
    )
    .get(
        "/:pageRef",
        {
            public: true,
            detail: { summary: "Fetch a Reliquary page with schema and lock status", tags: ["Reliquary Pages"] },
        },
        async ({ user, params, status }) => {
            const { space, page } = await resolveSpaceAndPage(params.spaceRef, params.pageRef)
            if (!space || !page) return status(404, { error: "Page not found." })
            const access = await getSpaceAccess(space, user ?? null)
            if (!access.canRead) return status(403, { error: "Forbidden" })

            // Record recent visit asynchronously for signed-in users
            if (user?.id) {
                void db.orm.reliquary_user_meta
                    .where({ userId: user.id })
                    .first()
                    .then(async (meta) => {
                        const existing = Array.isArray(meta?.recentVisits)
                            ? (meta.recentVisits as Array<{ spaceSlug: string; pageSlug: string; title: string; visitedAt: string }>)
                            : []
                        const filtered = existing.filter(
                            (v) => !(v.spaceSlug === space.slug && v.pageSlug === page.slug),
                        )
                        const next = [
                            { spaceSlug: space.slug, pageSlug: page.slug, title: page.title, visitedAt: new Date().toISOString() },
                            ...filtered,
                        ].slice(0, 15)
                        if (meta) {
                            await db.orm.reliquary_user_meta.where({ userId: user.id }).updateFirst({ recentVisits: next })
                        } else {
                            await db.orm.reliquary_user_meta.create({
                                id: crypto.randomUUID(),
                                userId: user.id,
                                bookmarks: [],
                                recentVisits: next,
                                updatedAt: new Date(),
                            })
                        }
                    })
                    .catch(() => {})
            }

            return {
                id: page.id,
                spaceId: space.id,
                spaceSlug: space.slug,
                spaceTitle: space.title,
                slug: page.slug,
                title: page.title,
                icon: page.icon,
                schema: page.schema,
                version: page.version,
                canEdit: access.canEdit,
                canManage: access.canManage,
                lock: formatLockStatus(page, user?.id),
                updatedAt: page.updatedAt.toISOString(),
            }
        },
    )
    .put(
        "/:pageRef",
        {
            body: t.Object({
                title: t.Optional(t.String({ minLength: 1, maxLength: 160 })),
                icon: t.Optional(t.String({ maxLength: 64 })),
                schema: t.Any(),
                snapshotLabel: t.Optional(t.String({ maxLength: 120 })),
            }),
            detail: { summary: "Save page schema (server-validated) and record a version snapshot", tags: ["Reliquary Pages"] },
        },
        async ({ user, params, body, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const { space, page } = await resolveSpaceAndPage(params.spaceRef, params.pageRef)
            if (!space || !page) return status(404, { error: "Page not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canEdit) return status(403, { error: "Forbidden" })

            const lock = formatLockStatus(page, user.id)
            if (lock.locked && !lock.isOwnedByCurrentUser) {
                return status(423, { error: "Page is currently locked by another editor." })
            }

            const check = validateSchemaOnServer(body.schema)
            if (!check.ok) return status(400, { error: check.error })

            const now = new Date()
            const nextVersion = page.version + 1

            // Save snapshot of previous version
            await db.orm.reliquary_page_snapshots.create({
                id: crypto.randomUUID(),
                pageId: page.id,
                spaceId: space.id,
                version: page.version,
                label: body.snapshotLabel ?? null,
                schema: page.schema,
                createdByUserId: user.id,
                createdAt: now,
            })

            // Purge snapshots older than 1 week and keep within per-page cap
            await pruneSnapshots(page.id)

            await db.orm.reliquary_pages.where({ id: page.id }).updateFirst({
                ...(body.title !== undefined ? { title: body.title.trim() } : {}),
                ...(body.icon !== undefined ? { icon: body.icon } : {}),
                schema: body.schema,
                version: nextVersion,
                updatedByUserId: user.id,
                lockedByUserId: null,
                lockExpiresAt: null,
                updatedAt: now,
            })

            await db.orm.reliquary_spaces.where({ id: space.id }).updateFirst({ updatedAt: now })
            return { ok: true, version: nextVersion, updatedAt: now.toISOString() }
        },
    )
    .delete(
        "/:pageRef",
        {
            detail: { summary: "Delete a page inside a space", tags: ["Reliquary Pages"] },
        },
        async ({ user, params, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const { space, page } = await resolveSpaceAndPage(params.spaceRef, params.pageRef)
            if (!space || !page) return status(404, { error: "Page not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canManage) return status(403, { error: "Forbidden" })

            await db.orm.reliquary_page_snapshots.where({ pageId: page.id }).deleteAndCount()
            await db.orm.reliquary_pages.where({ id: page.id }).deleteAndCount()
            return { ok: true }
        },
    )
    .post(
        "/:pageRef/lock",
        {
            detail: { summary: "Acquire or renew edit lock on a page", tags: ["Reliquary Pages"] },
        },
        async ({ user, params, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const { space, page } = await resolveSpaceAndPage(params.spaceRef, params.pageRef)
            if (!space || !page) return status(404, { error: "Page not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canEdit) return status(403, { error: "Forbidden" })

            const current = formatLockStatus(page, user.id)
            if (current.locked && !current.isOwnedByCurrentUser) {
                return status(423, { error: "Page is locked by another editor.", lock: current })
            }

            const expiresAt = new Date(Date.now() + LOCK_TTL_MS)
            await db.orm.reliquary_pages.where({ id: page.id }).updateFirst({
                lockedByUserId: user.id,
                lockExpiresAt: expiresAt,
            })
            return {
                locked: true,
                lockedByUserId: user.id,
                lockExpiresAt: expiresAt.toISOString(),
                isOwnedByCurrentUser: true,
            }
        },
    )
    .delete(
        "/:pageRef/lock",
        {
            detail: { summary: "Release edit lock on a page (force-unlock allowed for managers)", tags: ["Reliquary Pages"] },
        },
        async ({ user, params, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const { space, page } = await resolveSpaceAndPage(params.spaceRef, params.pageRef)
            if (!space || !page) return status(404, { error: "Page not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canEdit) return status(403, { error: "Forbidden" })

            const current = formatLockStatus(page, user.id)
            if (current.locked && !current.isOwnedByCurrentUser && !access.canManage) {
                return status(403, { error: "Only the lock owner or a space manager can unlock this page." })
            }

            await db.orm.reliquary_pages.where({ id: page.id }).updateFirst({
                lockedByUserId: null,
                lockExpiresAt: null,
            })
            return { ok: true }
        },
    )
    .get(
        "/:pageRef/snapshots",
        {
            detail: { summary: "List version snapshots for a page", tags: ["Reliquary Pages"] },
        },
        async ({ user, params, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const { space, page } = await resolveSpaceAndPage(params.spaceRef, params.pageRef)
            if (!space || !page) return status(404, { error: "Page not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canRead) return status(403, { error: "Forbidden" })

            const snaps = await pruneSnapshots(page.id)
            snaps.sort((a, b) => b.version - a.version)
            return {
                snapshots: snaps.map((s) => ({
                    id: s.id,
                    version: s.version,
                    label: s.label,
                    createdByUserId: s.createdByUserId,
                    createdAt: s.createdAt.toISOString(),
                })),
            }
        },
    )
    .post(
        "/:pageRef/snapshots/:snapshotId/restore",
        {
            detail: { summary: "Restore a page from a previous version snapshot", tags: ["Reliquary Pages"] },
        },
        async ({ user, params, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const { space, page } = await resolveSpaceAndPage(params.spaceRef, params.pageRef)
            if (!space || !page) return status(404, { error: "Page not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canEdit) return status(403, { error: "Forbidden" })

            const snap = await db.orm.reliquary_page_snapshots
                .where({ id: params.snapshotId, pageId: page.id })
                .first()
            if (!snap) return status(404, { error: "Snapshot not found." })

            const check = validateSchemaOnServer(snap.schema)
            if (!check.ok) return status(400, { error: check.error })

            const now = new Date()
            const nextVersion = page.version + 1
            await db.orm.reliquary_pages.where({ id: page.id }).updateFirst({
                schema: snap.schema,
                version: nextVersion,
                updatedByUserId: user.id,
                updatedAt: now,
            })
            return { ok: true, version: nextVersion, schema: snap.schema }
        },
    )

import { Elysia, t } from "elysia"
import { formatLockStatus, getSpaceAccess, slugify } from "../libs/access.ts"
import { db } from "../libs/prisma/db.ts"
import { validateSchemaOnServer } from "../libs/schema-validator.ts"
import { sessionPlugin } from "../libs/session.ts"

const DEFAULT_HOME_SCHEMA = {
    version: 2,
    meta: { title: "Overview", icon: "IconFileText" },
    config: { enabledProviders: [], showProviderComponents: false, maxWidth: "xl", padding: "page" },
    state: [],
    queries: [],
    i18n: { defaultLocale: "en", enabledLocales: ["en"], messages: { en: { heading: "Welcome", body: "Toggle Edit Mode to build this interactive page." } } },
    root: {
        id: "root",
        type: "Stack",
        props: { direction: "column", gap: "l" },
        children: [
            { id: "h1", type: "Header", props: { size: "l" }, children: ["{{ t.heading }}"] },
            { id: "p1", type: "Text", props: { variant: "muted" }, children: ["{{ t.body }}"] },
        ],
    },
}

export const spacesRoutes = new Elysia({
    name: "reliquary-spaces-routes",
    prefix: "/reliquary/spaces",
})
    .use(sessionPlugin)
    .get(
        "/",
        {
            public: true,
            query: t.Object({
                q: t.Optional(t.String({ maxLength: 128 })),
                scope: t.Optional(t.String()),
            }),
            detail: { summary: "List accessible Reliquary spaces", tags: ["Reliquary Spaces"] },
        },
        async ({ user, query }) => {
            const allSpaces = await db.orm.reliquary_spaces.all()
            const search = (query.q ?? "").trim().toLowerCase()
            const meta = user?.id
                ? await db.orm.reliquary_user_meta.where({ userId: user.id }).first()
                : null
            const bookmarks = new Set(Array.isArray(meta?.bookmarks) ? (meta.bookmarks as string[]) : [])

            const results = []
            for (const s of allSpaces) {
                const access = await getSpaceAccess(s, user ?? null)
                if (!access.canRead) continue
                if (query.scope === "mine" && s.ownerId !== user?.id) continue
                if (query.scope === "bookmarked" && !bookmarks.has(s.id)) continue
                if (search) {
                    const hay = `${s.title} ${s.description ?? ""} ${s.category} ${s.slug}`.toLowerCase()
                    if (!hay.includes(search)) continue
                }
                const pageCount = (await db.orm.reliquary_pages.where({ spaceId: s.id }).all()).length
                results.push({
                    id: s.id,
                    slug: s.slug,
                    title: s.title,
                    description: s.description,
                    icon: s.icon,
                    category: s.category,
                    tags: Array.isArray(s.tags) ? (s.tags as string[]) : [],
                    visibility: s.visibility,
                    ownerId: s.ownerId,
                    rootPageId: s.rootPageId,
                    pageCount,
                    isBookmarked: bookmarks.has(s.id),
                    canEdit: access.canEdit,
                    canManage: access.canManage,
                    role: access.role,
                    createdAt: s.createdAt.toISOString(),
                    updatedAt: s.updatedAt.toISOString(),
                })
            }

            results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            return { spaces: results }
        },
    )
    .post(
        "/",
        {
            body: t.Object({
                title: t.String({ minLength: 1, maxLength: 120 }),
                slug: t.Optional(t.String({ maxLength: 80 })),
                description: t.Optional(t.String({ maxLength: 500 })),
                icon: t.Optional(t.String({ maxLength: 64 })),
                category: t.Optional(t.String({ maxLength: 64 })),
                tags: t.Optional(t.Array(t.String({ maxLength: 32 }))),
                visibility: t.Optional(t.Union([t.Literal("PUBLIC"), t.Literal("AUTHENTICATED"), t.Literal("PRIVATE")])),
                initialSchema: t.Optional(t.Any()),
            }),
            detail: { summary: "Create a new Reliquary space with its root page", tags: ["Reliquary Spaces"] },
        },
        async ({ user, body, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })

            const schemaToStore = body.initialSchema ?? DEFAULT_HOME_SCHEMA
            const check = validateSchemaOnServer(schemaToStore)
            if (!check.ok) return status(400, { error: check.error })

            const baseSlug = slugify(body.slug || body.title)
            let finalSlug = baseSlug
            const existing = await db.orm.reliquary_spaces.where({ slug: finalSlug }).first()
            if (existing) {
                finalSlug = `${baseSlug}-${crypto.randomUUID().slice(0, 6)}`
            }

            const spaceId = crypto.randomUUID()
            const pageId = crypto.randomUUID()
            const now = new Date()

            const sidebarTree = [
                { id: pageId, slug: "overview", title: "Overview", icon: "IconFileText", pageId, children: [] },
            ]

            await db.orm.reliquary_spaces.create({
                id: spaceId,
                slug: finalSlug,
                title: body.title.trim(),
                description: body.description?.trim() ?? null,
                icon: body.icon ?? "IconBook",
                category: body.category ?? "General",
                tags: body.tags ?? [],
                visibility: body.visibility ?? "PRIVATE",
                ownerId: user.id,
                sidebarTree,
                rootPageId: pageId,
                createdAt: now,
                updatedAt: now,
            })

            await db.orm.reliquary_pages.create({
                id: pageId,
                spaceId,
                slug: "overview",
                title: "Overview",
                icon: "IconFileText",
                schema: schemaToStore,
                version: 1,
                createdByUserId: user.id,
                updatedByUserId: user.id,
                lockedByUserId: null,
                lockExpiresAt: null,
                createdAt: now,
                updatedAt: now,
            })

            return status(201, {
                id: spaceId,
                slug: finalSlug,
                rootPageId: pageId,
                rootPageSlug: "overview",
            })
        },
    )
    .get(
        "/:spaceRef",
        {
            public: true,
            detail: { summary: "Get space details, pages, and collaborators", tags: ["Reliquary Spaces"] },
        },
        async ({ user, params, status }) => {
            const space =
                (await db.orm.reliquary_spaces.where({ slug: params.spaceRef }).first()) ??
                (await db.orm.reliquary_spaces.where({ id: params.spaceRef }).first())
            if (!space) return status(404, { error: "Space not found." })

            const access = await getSpaceAccess(space, user ?? null)
            if (!access.canRead) return status(403, { error: "Forbidden" })

            const pages = await db.orm.reliquary_pages.where({ spaceId: space.id }).all()
            const collaborators = access.canManage
                ? await db.orm.reliquary_space_members.where({ spaceId: space.id }).all()
                : []

            const meta = user?.id
                ? await db.orm.reliquary_user_meta.where({ userId: user.id }).first()
                : null
            const bookmarks = new Set(Array.isArray(meta?.bookmarks) ? (meta.bookmarks as string[]) : [])

            return {
                id: space.id,
                slug: space.slug,
                title: space.title,
                description: space.description,
                icon: space.icon,
                category: space.category,
                tags: Array.isArray(space.tags) ? (space.tags as string[]) : [],
                visibility: space.visibility,
                ownerId: space.ownerId,
                sidebarTree: Array.isArray(space.sidebarTree) ? space.sidebarTree : [],
                rootPageId: space.rootPageId,
                isBookmarked: bookmarks.has(space.id),
                canEdit: access.canEdit,
                canManage: access.canManage,
                role: access.role,
                pages: pages.map((p) => ({
                    id: p.id,
                    slug: p.slug,
                    title: p.title,
                    icon: p.icon,
                    version: p.version,
                    lock: formatLockStatus(p, user?.id),
                    updatedAt: p.updatedAt.toISOString(),
                })),
                collaborators: collaborators.map((m) => ({
                    id: m.id,
                    userId: m.userId,
                    role: m.role,
                    createdAt: m.createdAt.toISOString(),
                })),
                createdAt: space.createdAt.toISOString(),
                updatedAt: space.updatedAt.toISOString(),
            }
        },
    )
    .patch(
        "/:spaceRef",
        {
            body: t.Object({
                title: t.Optional(t.String({ minLength: 1, maxLength: 120 })),
                description: t.Optional(t.String({ maxLength: 500 })),
                icon: t.Optional(t.String({ maxLength: 64 })),
                category: t.Optional(t.String({ maxLength: 64 })),
                visibility: t.Optional(t.Union([t.Literal("PUBLIC"), t.Literal("AUTHENTICATED"), t.Literal("PRIVATE")])),
                sidebarTree: t.Optional(t.Any()),
            }),
            detail: { summary: "Update space metadata or sidebar structure", tags: ["Reliquary Spaces"] },
        },
        async ({ user, params, body, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const space =
                (await db.orm.reliquary_spaces.where({ slug: params.spaceRef }).first()) ??
                (await db.orm.reliquary_spaces.where({ id: params.spaceRef }).first())
            if (!space) return status(404, { error: "Space not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canManage) return status(403, { error: "Forbidden" })

            await db.orm.reliquary_spaces.where({ id: space.id }).updateFirst({
                ...(body.title !== undefined ? { title: body.title.trim() } : {}),
                ...(body.description !== undefined ? { description: body.description.trim() } : {}),
                ...(body.icon !== undefined ? { icon: body.icon } : {}),
                ...(body.category !== undefined ? { category: body.category } : {}),
                ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
                ...(body.sidebarTree !== undefined ? { sidebarTree: body.sidebarTree } : {}),
                updatedAt: new Date(),
            })
            return { ok: true }
        },
    )
    .delete(
        "/:spaceRef",
        {
            detail: { summary: "Delete a space and all its pages/snapshots", tags: ["Reliquary Spaces"] },
        },
        async ({ user, params, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const space =
                (await db.orm.reliquary_spaces.where({ slug: params.spaceRef }).first()) ??
                (await db.orm.reliquary_spaces.where({ id: params.spaceRef }).first())
            if (!space) return status(404, { error: "Space not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canManage) return status(403, { error: "Forbidden" })

            await db.orm.reliquary_page_snapshots.where({ spaceId: space.id }).deleteAndCount()
            await db.orm.reliquary_pages.where({ spaceId: space.id }).deleteAndCount()
            await db.orm.reliquary_space_members.where({ spaceId: space.id }).deleteAndCount()
            await db.orm.reliquary_spaces.where({ id: space.id }).deleteAndCount()
            return { ok: true }
        },
    )
    .post(
        "/:spaceRef/bookmark",
        {
            detail: { summary: "Toggle space bookmark for current user", tags: ["Reliquary Spaces"] },
        },
        async ({ user, params, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const space =
                (await db.orm.reliquary_spaces.where({ slug: params.spaceRef }).first()) ??
                (await db.orm.reliquary_spaces.where({ id: params.spaceRef }).first())
            if (!space) return status(404, { error: "Space not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canRead) return status(403, { error: "Forbidden" })

            const meta = await db.orm.reliquary_user_meta.where({ userId: user.id }).first()
            const current = new Set(Array.isArray(meta?.bookmarks) ? (meta.bookmarks as string[]) : [])
            let bookmarked = false
            if (current.has(space.id)) {
                current.delete(space.id)
            } else {
                current.add(space.id)
                bookmarked = true
            }
            const nextList = Array.from(current)
            if (meta) {
                await db.orm.reliquary_user_meta.where({ userId: user.id }).updateFirst({
                    bookmarks: nextList,
                    updatedAt: new Date(),
                })
            } else {
                await db.orm.reliquary_user_meta.create({
                    id: crypto.randomUUID(),
                    userId: user.id,
                    bookmarks: nextList,
                    recentVisits: [],
                    updatedAt: new Date(),
                })
            }
            return { bookmarked }
        },
    )
    .post(
        "/:spaceRef/members",
        {
            body: t.Object({
                userId: t.String({ minLength: 1 }),
                role: t.Union([t.Literal("VIEWER"), t.Literal("EDITOR"), t.Literal("ADMIN")]),
            }),
            detail: { summary: "Add or update a collaborator in a space", tags: ["Reliquary Spaces"] },
        },
        async ({ user, params, body, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const space =
                (await db.orm.reliquary_spaces.where({ slug: params.spaceRef }).first()) ??
                (await db.orm.reliquary_spaces.where({ id: params.spaceRef }).first())
            if (!space) return status(404, { error: "Space not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canManage) return status(403, { error: "Forbidden" })

            const existing = await db.orm.reliquary_space_members
                .where({ spaceId: space.id, userId: body.userId })
                .first()
            const now = new Date()
            if (existing) {
                await db.orm.reliquary_space_members.where({ id: existing.id }).updateFirst({
                    role: body.role,
                    updatedAt: now,
                })
                return { id: existing.id, userId: body.userId, role: body.role }
            }
            const id = crypto.randomUUID()
            await db.orm.reliquary_space_members.create({
                id,
                spaceId: space.id,
                userId: body.userId,
                role: body.role,
                addedById: user.id,
                createdAt: now,
                updatedAt: now,
            })
            return status(201, { id, userId: body.userId, role: body.role })
        },
    )
    .delete(
        "/:spaceRef/members/:memberUserId",
        {
            detail: { summary: "Remove a collaborator from a space", tags: ["Reliquary Spaces"] },
        },
        async ({ user, params, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })
            const space =
                (await db.orm.reliquary_spaces.where({ slug: params.spaceRef }).first()) ??
                (await db.orm.reliquary_spaces.where({ id: params.spaceRef }).first())
            if (!space) return status(404, { error: "Space not found." })
            const access = await getSpaceAccess(space, user)
            if (!access.canManage) return status(403, { error: "Forbidden" })

            await db.orm.reliquary_space_members
                .where({ spaceId: space.id, userId: params.memberUserId })
                .deleteAndCount()
            return { ok: true }
        },
    )

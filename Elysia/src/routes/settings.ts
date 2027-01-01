import { Elysia, t } from "elysia"
import { formatLockStatus } from "../libs/access.ts"
import { db } from "../libs/prisma/db.ts"
import { sessionPlugin } from "../libs/session.ts"

export const settingsRoutes = new Elysia({
    name: "reliquary-settings-routes",
    prefix: "/reliquary/settings",
})
    .use(sessionPlugin)
    .get(
        "/",
        {
            detail: { summary: "Get current user's Reliquary editor preferences & active locks", tags: ["Reliquary Settings"] },
        },
        async ({ user, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })

            const meta = await db.orm.reliquary_user_meta.where({ userId: user.id }).first()
            const lockedPages = await db.orm.reliquary_pages.where({ lockedByUserId: user.id }).all()
            const activeLocks = []
            for (const p of lockedPages) {
                const lock = formatLockStatus(p, user.id)
                if (!lock.locked) continue
                const space = await db.orm.reliquary_spaces.where({ id: p.spaceId }).first()
                activeLocks.push({
                    pageId: p.id,
                    pageSlug: p.slug,
                    pageTitle: p.title,
                    spaceId: p.spaceId,
                    spaceSlug: space?.slug ?? p.spaceId,
                    spaceTitle: space?.title ?? "Unknown Space",
                    lockExpiresAt: lock.lockExpiresAt,
                })
            }

            return {
                preferences: {
                    defaultEditSubMode: meta?.defaultEditSubMode ?? "build",
                    inspectorSide: meta?.inspectorSide ?? "right",
                    showBindingBadges: meta?.showBindingBadges ?? true,
                    defaultLocale: meta?.defaultLocale ?? "en",
                },
                recentVisits: Array.isArray(meta?.recentVisits) ? meta.recentVisits : [],
                activeLocks,
            }
        },
    )
    .patch(
        "/",
        {
            body: t.Object({
                defaultEditSubMode: t.Optional(t.Union([t.Literal("build"), t.Literal("interact")])),
                inspectorSide: t.Optional(t.Union([t.Literal("left"), t.Literal("right")])),
                showBindingBadges: t.Optional(t.Boolean()),
                defaultLocale: t.Optional(t.String({ maxLength: 16 })),
            }),
            detail: { summary: "Update current user's Reliquary editor preferences", tags: ["Reliquary Settings"] },
        },
        async ({ user, body, status }) => {
            if (!user?.id) return status(401, { error: "Unauthorized" })

            const meta = await db.orm.reliquary_user_meta.where({ userId: user.id }).first()
            if (meta) {
                await db.orm.reliquary_user_meta.where({ userId: user.id }).updateFirst({
                    ...(body.defaultEditSubMode !== undefined ? { defaultEditSubMode: body.defaultEditSubMode } : {}),
                    ...(body.inspectorSide !== undefined ? { inspectorSide: body.inspectorSide } : {}),
                    ...(body.showBindingBadges !== undefined ? { showBindingBadges: body.showBindingBadges } : {}),
                    ...(body.defaultLocale !== undefined ? { defaultLocale: body.defaultLocale } : {}),
                    updatedAt: new Date(),
                })
            } else {
                await db.orm.reliquary_user_meta.create({
                    id: crypto.randomUUID(),
                    userId: user.id,
                    bookmarks: [],
                    recentVisits: [],
                    defaultEditSubMode: body.defaultEditSubMode ?? "build",
                    inspectorSide: body.inspectorSide ?? "right",
                    showBindingBadges: body.showBindingBadges ?? true,
                    defaultLocale: body.defaultLocale ?? "en",
                    updatedAt: new Date(),
                })
            }
            return { ok: true }
        },
    )

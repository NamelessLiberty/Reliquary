import { db } from "./prisma/db.ts"

export type SpaceRole = "VIEWER" | "EDITOR" | "ADMIN"

export interface AccessUser {
    id: string
    permissions?: string[]
    roles?: string[]
}

export interface SpaceRecord {
    id: string
    slug: string
    title: string
    description: string | null
    icon: string | null
    category: string
    tags: unknown
    visibility: string
    ownerId: string
    sidebarTree: unknown
    rootPageId: string | null
    createdAt: Date
    updatedAt: Date
}

export const LOCK_TTL_MS = 5 * 60 * 1000 // 5 minutes without heartbeat
export const MAX_SNAPSHOTS_PER_PAGE = 25
export const SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000 // 7 days max retention

export function isGlobalAdmin(user: AccessUser | null | undefined): boolean {
    if (!user) return false
    const perms = user.permissions ?? []
    const roles = user.roles ?? []
    return (
        perms.includes("reliquary.*") ||
        perms.includes("reliquary.admin") ||
        perms.includes("*") ||
        roles.includes("Reliquary-admin") ||
        roles.includes("admin")
    )
}

export async function getSpaceAccess(
    space: SpaceRecord,
    user: AccessUser | null | undefined,
): Promise<{
    canRead: boolean
    canEdit: boolean
    canManage: boolean
    role: SpaceRole | "OWNER" | null
}> {
    if (user && isGlobalAdmin(user)) {
        return { canRead: true, canEdit: true, canManage: true, role: "ADMIN" }
    }
    if (user && space.ownerId === user.id) {
        return { canRead: true, canEdit: true, canManage: true, role: "OWNER" }
    }

    if (user) {
        const member = await db.orm.reliquary_space_members
            .where({ spaceId: space.id, userId: user.id })
            .first()
        if (member) {
            const role = member.role as SpaceRole
            return {
                canRead: true,
                canEdit: role === "EDITOR" || role === "ADMIN",
                canManage: role === "ADMIN",
                role,
            }
        }
    }

    if (space.visibility === "PUBLIC") {
        return { canRead: true, canEdit: false, canManage: false, role: null }
    }
    if (space.visibility === "AUTHENTICATED" && user?.id) {
        return { canRead: true, canEdit: false, canManage: false, role: null }
    }
    return { canRead: false, canEdit: false, canManage: false, role: null }
}

export function slugify(input: string): string {
    const cleaned = input
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 64)
    return cleaned || `item-${Date.now().toString(36)}`
}

export function formatLockStatus(
    page: { lockedByUserId: string | null; lockExpiresAt: Date | null },
    currentUserId?: string,
) {
    const now = Date.now()
    const active =
        Boolean(page.lockedByUserId) &&
        Boolean(page.lockExpiresAt) &&
        page.lockExpiresAt!.getTime() > now
    return {
        locked: active,
        lockedByUserId: active ? page.lockedByUserId : null,
        lockExpiresAt: active ? page.lockExpiresAt!.toISOString() : null,
        isOwnedByCurrentUser: active && Boolean(currentUserId) && page.lockedByUserId === currentUserId,
    }
}

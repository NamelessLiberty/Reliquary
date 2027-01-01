import {
    buildRbacModelSchemas,
    syncAppRoles as syncRolesToEleuthia,
    type PermissionDefinition,
    type RoleDefinition,
} from "@namelessliberty/shared/session"
import { defaultsConfig } from "./config/defaults.ts"
import { discovery } from "./discovery.ts"
import { logger } from "./logger.ts"

const rbacLogger = logger.getChild("rbac")

export const APP_PERMISSIONS: PermissionDefinition[] = [
    {
        id: `${defaultsConfig.id}.spaces.read`,
        description: "View Reliquary spaces and pages",
    },
    {
        id: `${defaultsConfig.id}.spaces.write`,
        description: "Create and edit Reliquary spaces and pages",
    },
    {
        id: `${defaultsConfig.id}.spaces.manage`,
        description: "Manage collaborators, visibility, locks, and deletion in Reliquary",
    },
    {
        id: `${defaultsConfig.id}.admin`,
        description: "Full Reliquary administration",
    },
]

export const APP_ROLES: RoleDefinition[] = [
    {
        id: `${defaultsConfig.name}-user`,
        appId: defaultsConfig.id,
        description: "Standard Reliquary user (read + own spaces)",
        permissions: [`${defaultsConfig.id}.spaces.read`, `${defaultsConfig.id}.spaces.write`],
    },
    {
        id: `${defaultsConfig.name}-editor`,
        appId: defaultsConfig.id,
        description: "Reliquary editor",
        permissions: [`${defaultsConfig.id}.spaces.read`, `${defaultsConfig.id}.spaces.write`],
    },
    {
        id: `${defaultsConfig.name}-admin`,
        appId: defaultsConfig.id,
        description: "Reliquary administrator",
        permissions: [`${defaultsConfig.id}.*`],
    },
]

export const appRbacModels = buildRbacModelSchemas({
    prefix: defaultsConfig.name,
    permissions: APP_PERMISSIONS,
    roles: APP_ROLES,
})

export async function syncAppRoles(delaysMs?: readonly number[]): Promise<void> {
    await syncRolesToEleuthia({
        appId: defaultsConfig.id,
        roles: APP_ROLES,
        appClient: discovery.appClient,
        logger: rbacLogger,
        delaysMs,
    })
}

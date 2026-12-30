import { permissionIds, type PermissionId } from '@rebroid/core/access/permissions'

export type { PermissionId }
export type PermissionMap = Partial<Record<PermissionId, boolean>>

export type ResourceQuota = {
  maxOpenApps: number | null
  maxSessionSeconds: number | null
  maxMemoryMb: number | null
  maxCpuCpus: number | null
}

export const allPermissionIds: readonly PermissionId[] = permissionIds

export const fullPermissions = allPermissionIds.reduce<PermissionMap>((permissions, id) => {
  permissions[id] = true
  return permissions
}, {})

export const defaultUserPermissions: PermissionMap = {
  'applications:create': true,
  'applications:start': true,
  'applications:stop': true,
  'applications:delete': true,
  'applications:update-apk': true,
  'applications:upload-apk': true,
  'applications:use-redroid-images': true,
  'applications:switch-profile': true,
  'applications:view-logs': true,
  'applications:transfer-files': true,
  'applications:sync-clipboard': true,
  'applications:control-viewer': true,
  'applications:capture-screenshot': true,
  'automations:manage': true,
  'automations:run': true,
  'automations:run-ai': true
}

export const defaultUserQuota: ResourceQuota = {
  maxOpenApps: 2,
  maxSessionSeconds: 3600,
  maxMemoryMb: 2048,
  maxCpuCpus: 2
}

export const unlimitedQuota: ResourceQuota = {
  maxOpenApps: null,
  maxSessionSeconds: null,
  maxMemoryMb: null,
  maxCpuCpus: null
}

export const normalizeGroupQuota = ({
  maxOpenApps = defaultUserQuota.maxOpenApps,
  maxSessionSeconds = defaultUserQuota.maxSessionSeconds,
  maxMemoryMb = defaultUserQuota.maxMemoryMb,
  maxCpuCpus = defaultUserQuota.maxCpuCpus
}: Partial<ResourceQuota>): ResourceQuota => ({ maxOpenApps, maxSessionSeconds, maxMemoryMb, maxCpuCpus })

export const hasPermission = (permissions: PermissionMap, permission: PermissionId) => permissions[permission] === true

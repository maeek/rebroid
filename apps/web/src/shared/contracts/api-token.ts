export const apiTokenScopes = [
  'apps:read',
  'apps:write',
  'devices:read',
  'devices:write',
  'workflows:read',
  'workflows:write',
  'runs:read',
  'runs:start',
  'runs:cancel',
  'webhooks:read',
  'webhooks:write',
  'virtual-machines:read',
  // Alone it allows nothing: the other scopes of the token then also apply to workflows for virtual machines.
  'virtual-machines:use',
  'container-workspaces:read',
  // As `virtual-machines:use`, for workflows that run on container workspaces.
  'container-workspaces:use',
  'apks:read',
  'apks:write',
  'users:read',
  'users:write',
  'users:manage-admins',
  'groups:read',
  'groups:write',
  'audit:read',
  'platform:read',
  'platform:write'
] as const

export type ApiTokenScope = (typeof apiTokenScopes)[number]

export const apiTokenExpiryDays = [7, 30, 90, 365] as const

export interface ApiTokenSummary {
  id: string
  name: string
  scopes: ApiTokenScope[]
  createdAt: number
  expiresAt: number
  lastUsedAt: number | null
}

export interface CreateApiTokenInput {
  name: string
  scopes: ApiTokenScope[]
  expiryDays: number
}

export const personalTokenScopeOptions = (isPlatformAdmin: boolean) =>
  apiTokenScopes.filter(scope => isPlatformAdmin || !/^(users|groups|audit|platform):/.test(scope))

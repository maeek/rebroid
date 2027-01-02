export const apiTokenScopes = [
  'apps:read',
  'apps:write',
  // The log and the files of Android devices, together with the scope to read or to change them.
  'apps:files',
  'devices:read',
  'devices:write',
  // To remember a phone and let workflows connect it by themselves, together with the scope to change them.
  'devices:manage',
  'workflows:read',
  'workflows:write',
  'runs:read',
  'runs:start',
  'runs:cancel',
  'webhooks:read',
  'webhooks:write',
  'virtual-machines:read',
  // Alone it allows nothing. Workflows of the token can then run on virtual machines, and a token that also has
  // `virtual-machines:write` can start and stop them.
  'virtual-machines:use',
  'virtual-machines:write',
  'container-workspaces:read',
  // As `virtual-machines:use`, for container workspaces.
  'container-workspaces:use',
  'container-workspaces:write',
  'remote-desktops:read',
  'remote-desktops:write',
  // As `virtual-machines:use`, for Docker containers that Rebroid did not create. The access rules decide too.
  'containers:use',
  'docker:read',
  'docker:write',
  'hosts:read',
  'hosts:write',
  'apks:read',
  'apks:write',
  // Messages to the destinations for alerts that accept them.
  'notifications:send',
  'users:read',
  'users:write',
  'users:manage-admins',
  'groups:read',
  'groups:write',
  'audit:read',
  'platform:read',
  // Features, settings, AI providers and maintenance schedules.
  'platform:write',
  // The rest of Rebroid, such as its logs, backups, alerts and egress gateways, together with one of the two before.
  'platform:manage'
] as const

/** Where AI assistants reach the MCP server. Their tokens work only there, and API tokens only elsewhere. */
export const mcpPath = '/api/mcp'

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
  apiTokenScopes.filter(
    scope => isPlatformAdmin || !/^(containers|docker|hosts|users|groups|audit|platform):/.test(scope)
  )

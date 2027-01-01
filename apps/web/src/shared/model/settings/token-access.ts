import type { ApiTokenScope } from '@/shared/contracts/api-token'

/** How much an API token may do in one area, from the least to the most. */
type TokenAccessLevel =
  'view' | 'edit' | 'files' | 'use' | 'manage' | 'run' | 'send' | 'control' | 'shell' | 'full' | 'all'

type LevelScopes = readonly [TokenAccessLevel, readonly ApiTokenScope[]]

/** The areas of an API token, as a person chooses them. A level has the scopes of those before it as well. */
export const tokenAccessGroups = [
  {
    id: 'machines',
    areas: [
      {
        id: 'assistant',
        levels: [
          ['control', ['machines:control']],
          ['shell', ['machines:shell']]
        ]
      },
      {
        id: 'android',
        levels: [
          ['view', ['apps:read']],
          ['edit', ['apps:write']],
          ['files', ['apps:files']]
        ]
      },
      {
        id: 'external',
        levels: [
          ['view', ['devices:read']],
          ['edit', ['devices:write']]
        ]
      },
      {
        id: 'virtualMachines',
        levels: [
          ['view', ['virtual-machines:read']],
          ['use', ['virtual-machines:use']],
          ['manage', ['virtual-machines:write']]
        ]
      },
      {
        id: 'workspaces',
        levels: [
          ['view', ['container-workspaces:read']],
          ['use', ['container-workspaces:use']],
          ['manage', ['container-workspaces:write']]
        ]
      },
      {
        id: 'remoteDesktops',
        levels: [
          ['view', ['remote-desktops:read']],
          ['edit', ['remote-desktops:write']]
        ]
      },
      { id: 'containers', levels: [['use', ['containers:use']]] }
    ]
  },
  {
    id: 'automation',
    areas: [
      {
        id: 'workflows',
        levels: [
          ['view', ['workflows:read']],
          ['edit', ['workflows:write']]
        ]
      },
      {
        id: 'runs',
        levels: [
          ['view', ['runs:read']],
          ['run', ['runs:start', 'runs:cancel']]
        ]
      },
      {
        id: 'webhooks',
        levels: [
          ['view', ['webhooks:read']],
          ['edit', ['webhooks:write']]
        ]
      },
      {
        id: 'apks',
        levels: [
          ['view', ['apks:read']],
          ['edit', ['apks:write']]
        ]
      },
      { id: 'messages', levels: [['send', ['notifications:send']]] }
    ]
  },
  {
    id: 'administration',
    areas: [
      {
        id: 'docker',
        levels: [
          ['view', ['docker:read']],
          ['edit', ['docker:write']]
        ]
      },
      {
        id: 'hosts',
        levels: [
          ['view', ['hosts:read']],
          ['edit', ['hosts:write']]
        ]
      },
      {
        id: 'users',
        levels: [
          ['view', ['users:read']],
          ['edit', ['users:write']],
          ['full', ['users:manage-admins']]
        ]
      },
      {
        id: 'groups',
        levels: [
          ['view', ['groups:read']],
          ['edit', ['groups:write']]
        ]
      },
      { id: 'audit', levels: [['view', ['audit:read']]] },
      {
        id: 'platform',
        levels: [
          ['view', ['platform:read']],
          ['edit', ['platform:write']],
          ['all', ['platform:manage']]
        ]
      }
    ]
  }
] as const satisfies readonly {
  id: string
  areas: readonly { id: string; levels: readonly LevelScopes[] }[]
}[]

type TokenAreaId = (typeof tokenAccessGroups)[number]['areas'][number]['id']
export type TokenAccess = Partial<Record<TokenAreaId, TokenAccessLevel>>
type TokenArea = { id: TokenAreaId; levels: readonly LevelScopes[] }

const areas: readonly TokenArea[] = tokenAccessGroups.flatMap<TokenArea>(group => group.areas)

/** The levels of an area that an account may give, which are those whose scopes it may give. */
export const offeredLevels = ({ levels }: TokenArea, offered: readonly ApiTokenScope[]) =>
  levels.filter(([, scopes]) => scopes.every(scope => offered.includes(scope))).map(([level]) => level)

const scopesUpTo = ({ levels }: TokenArea, level: TokenAccessLevel | undefined): ApiTokenScope[] => {
  const end = levels.findIndex(([id]) => id === level)
  return levels.slice(0, end + 1).flatMap(([, scopes]) => scopes)
}

export const scopesOfAccess = (access: TokenAccess): ApiTokenScope[] =>
  areas.flatMap(area => scopesUpTo(area, access[area.id]))

/**
 * What a token may do in each area. A token made with other scopes than those of a level, through an older form, has
 * the rest in `other`, so that the levels never say less or more than it may do.
 */
export const accessOfScopes = (scopes: readonly ApiTokenScope[]) => {
  const access: TokenAccess = {}
  const other: ApiTokenScope[] = []
  for (const area of areas) {
    const held = area.levels.flatMap(([, ofLevel]) => ofLevel).filter(scope => scopes.includes(scope))
    const level = area.levels.findLast(([id]) => scopesUpTo(area, id).every(scope => held.includes(scope)))?.[0]
    if (level) access[area.id] = level
    const covered = scopesUpTo(area, level)
    other.push(...held.filter(scope => !covered.includes(scope)))
  }
  return { access, other }
}

/** Starting points for what people make tokens for. */
export const tokenPresets = {
  assistant: {
    assistant: 'control',
    android: 'files',
    external: 'edit',
    virtualMachines: 'manage',
    workspaces: 'manage',
    remoteDesktops: 'edit',
    apks: 'edit',
    workflows: 'edit',
    runs: 'run',
    webhooks: 'edit',
    messages: 'send'
  },
  automation: { android: 'view', apks: 'edit', workflows: 'view', runs: 'run' },
  monitoring: {
    android: 'view',
    external: 'view',
    virtualMachines: 'view',
    workspaces: 'view',
    workflows: 'view',
    runs: 'view'
  }
} as const satisfies Record<string, TokenAccess>
export type TokenPreset = keyof typeof tokenPresets

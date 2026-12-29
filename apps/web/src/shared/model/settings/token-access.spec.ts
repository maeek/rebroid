import { describe, expect, it } from 'vitest'
import { apiTokenScopes, personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { accessOfScopes, offeredLevels, scopesOfAccess, tokenAccessGroups, tokenPresets } from './token-access'

const areas = tokenAccessGroups.flatMap(group => [...group.areas])

describe('the access of an API token', () => {
  it('has every scope in exactly one level', () => {
    const scopes = areas.flatMap(area => area.levels.flatMap(([, ofLevel]) => [...ofLevel]))
    expect(scopes.toSorted()).toEqual(apiTokenScopes.toSorted())
  })

  it('gives a level the scopes of those before it, and reads them back', () => {
    const access = { users: 'full', runs: 'run', assistant: 'shell' } as const
    const scopes = scopesOfAccess(access)
    expect(scopes.toSorted()).toEqual(
      [
        'machines:control',
        'machines:shell',
        'runs:cancel',
        'runs:read',
        'runs:start',
        'users:manage-admins',
        'users:read',
        'users:write'
      ].toSorted()
    )
    expect(accessOfScopes(scopes)).toEqual({ access, other: [] })
  })

  it('names the scopes of an older token that no level covers', () => {
    expect(accessOfScopes(['runs:read', 'runs:start', 'apps:write'])).toEqual({
      access: { runs: 'view' },
      other: ['apps:write', 'runs:start']
    })
  })

  it('offers an account only what it may give', () => {
    const offered = personalTokenScopeOptions(false)
    const levels = Object.fromEntries(areas.map(area => [area.id, offeredLevels(area, offered)]))
    expect(levels).toMatchObject({ containers: [], users: [], platform: [], runs: ['view', 'run'] })
    for (const preset of Object.values(tokenPresets))
      expect(scopesOfAccess(preset).every(scope => offered.includes(scope))).toBe(true)
  })
})

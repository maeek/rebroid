import { describe, expect, it } from 'vitest'
import { apiTokenScopes, personalTokenScopeOptions } from '@/shared/contracts/api-token'
import { offeredLevels, scopesOfAccess, tokenAccessGroups, tokenPresets } from './token-access'

const areas = tokenAccessGroups.flatMap(group => [...group.areas])

describe('the access of an API token', () => {
  it('has every scope in exactly one level', () => {
    const scopes = areas.flatMap(area => area.levels.flatMap(([, ofLevel]) => [...ofLevel]))
    expect(scopes.toSorted()).toEqual(apiTokenScopes.toSorted())
  })

  it('offers an account only what it may give', () => {
    const offered = personalTokenScopeOptions(false)
    const levels = Object.fromEntries(areas.map(area => [area.id, offeredLevels(area, offered)]))
    expect(levels).toMatchObject({ containers: [], users: [], platform: [], runs: ['view', 'run'] })
    for (const preset of Object.values(tokenPresets))
      expect(scopesOfAccess(preset).every(scope => offered.includes(scope))).toBe(true)
  })
})

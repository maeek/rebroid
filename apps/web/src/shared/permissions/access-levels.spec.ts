import { describe, expect, it } from 'vitest'
import { allAreas, type AccessAreaId } from './access-areas'
import { decisionOf, effectOf, levelsOf, missingNeeds, withDecision, withLevel } from './access-levels'
import { type PermissionMap } from './permissions'

const area = (id: AccessAreaId) => allAreas.find(candidate => candidate.id === id)!

describe('access levels', () => {
  it('leave out a level that an area does not have', () => {
    expect(levelsOf(area('virtual-machines'))).toEqual(['none', 'view', 'standard', 'full'])
    expect(levelsOf(area('apks'))).toEqual(['none', 'standard', 'full'])
    expect(levelsOf(area('remote-desktops'))).toEqual(['none', 'view', 'full'])
    expect(levelsOf(area('api-tokens'))).toEqual(['none', 'full'])
  })

  it('say that network steps need the network access of Android devices too', () => {
    const permissions = withLevel(area('workflows'), {}, 'full')
    expect(missingNeeds(permissions, 'automations:manage-network')).toEqual(['applications:configure-egress'])
    expect(withDecision({}, 'automations:manage-network', 'allow')).toEqual({
      'automations:run': true,
      'automations:manage-network': true,
      'applications:configure-egress': true
    })
  })
})

describe('a decision on one permission', () => {
  it('grants the first alternative only when none is there', () => {
    expect(withDecision({}, 'applications:create', 'allow')).toEqual({
      'applications:create': true,
      'applications:use-redroid-images': true
    })
    const custom: PermissionMap = { 'applications:use-custom-images': true }
    expect(withDecision(custom, 'applications:create', 'allow')).toEqual({ ...custom, 'applications:create': true })
  })

  it('keeps what builds on a permission that is taken away, and says what is missing', () => {
    const granted = withDecision({}, 'virtual-machines:control-console', 'allow')
    const without = withDecision(granted, 'virtual-machines:view', 'unset')
    expect(decisionOf(without, 'virtual-machines:control-console')).toBe('allow')
    expect(missingNeeds(without, 'virtual-machines:control-console')).toEqual(['virtual-machines:view'])
    expect(missingNeeds({ 'applications:create': true }, 'applications:create')).toEqual([
      'applications:use-redroid-images',
      'applications:use-custom-images'
    ])
  })

  it('has no effect while something it needs is missing or off', () => {
    const none = () => false
    expect(effectOf({ 'applications:create': true }, 'applications:create', none)).toBe('ineffective')
    const start: PermissionMap = { 'applications:start': true, 'applications:stop': false }
    expect(effectOf(start, 'applications:start', none)).toBe('allowed')
    expect(effectOf(start, 'applications:start', key => key === 'feature.android')).toBe('ineffective')
    expect(effectOf(start, 'applications:stop', none)).toBe('denied')
    expect(effectOf(start, 'applications:delete', none)).toBe('notAllowed')
  })
})

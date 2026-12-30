import { describe, expect, it } from 'vitest'
import { allAreas, areaOf, permissionRule, rulesOf, type AccessAreaId } from './access-areas'
import {
  changedPermissions,
  decisionOf,
  effectOf,
  levelIn,
  levelsOf,
  missingNeeds,
  newGroupPermissions,
  withDecision,
  withLevel
} from './access-levels'
import { defaultUserPermissions, fullPermissions, type PermissionMap } from './permissions'

const area = (id: AccessAreaId) => allAreas.find(candidate => candidate.id === id)!

describe('access levels', () => {
  it('leave out a level that an area does not have', () => {
    expect(levelsOf(area('virtual-machines'))).toEqual(['none', 'view', 'standard', 'full'])
    expect(levelsOf(area('apks'))).toEqual(['none', 'standard', 'full'])
    expect(levelsOf(area('remote-desktops'))).toEqual(['none', 'view', 'full'])
    expect(levelsOf(area('api-tokens'))).toEqual(['none', 'full'])
  })

  it.each(allAreas.flatMap(each => levelsOf(each).map(level => [each.id, level] as const)))(
    '%s reads as %s after it was set, and grants everything it needs of the area',
    (id, level) => {
      const permissions = withLevel(area(id), {}, level)
      expect(levelIn(area(id), permissions)).toBe(level)
      for (const { id: granted } of rulesOf(area(id)))
        if (permissions[granted])
          // A level never reaches into another area. The row of the permission offers to turn on what is missing there.
          expect(missingNeeds(permissions, granted).filter(need => areaOf(need) === id)).toEqual([])
    }
  )

  it('say that network steps need the network access of Android devices too', () => {
    const permissions = withLevel(area('workflows'), {}, 'full')
    expect(missingNeeds(permissions, 'automations:manage-network')).toEqual(['applications:configure-egress'])
    expect(withDecision({}, 'automations:manage-network', 'allow')).toEqual({
      'automations:run': true,
      'automations:manage-network': true,
      'applications:configure-egress': true
    })
  })

  it('call the permissions of the Users group standard', () => {
    for (const id of ['android', 'apks', 'workflows'] as const)
      expect(levelIn(area(id), defaultUserPermissions)).toBe('standard')
    expect(levelIn(area('virtual-machines'), defaultUserPermissions)).toBe('none')
  })

  it('replace the whole area, also its denials, and nothing outside it', () => {
    const before: PermissionMap = { 'virtual-machines:delete': false, 'remote-desktops:view': true }
    expect(levelIn(area('virtual-machines'), before)).toBe('custom')
    expect(withLevel(area('virtual-machines'), before, 'view')).toEqual({
      'remote-desktops:view': true,
      'virtual-machines:view': true,
      'virtual-machines:open-console': true
    })
    expect(before).toHaveProperty('virtual-machines:delete')
  })

  it('call a level with one more or one less permission custom', () => {
    const standard = withLevel(area('containers'), {}, 'standard')
    expect(levelIn(area('containers'), withDecision(standard, 'container-workspaces:operate', 'unset'))).toBe('custom')
    expect(levelIn(area('containers'), withDecision(standard, 'container-workspaces:operate', 'deny'))).toBe('custom')
  })
})

describe('a new group', () => {
  it('lets its members look, without input, changes or deletion', () => {
    expect(newGroupPermissions).toEqual({
      'applications:capture-screenshot': true,
      'applications:view-logs': true,
      'virtual-machines:view': true,
      'virtual-machines:open-console': true,
      'container-workspaces:view': true,
      'container-workspaces:open': true,
      'remote-desktops:view': true
    })
    for (const id of changedPermissions({}, newGroupPermissions)) expect(permissionRule(id).caution).toBeUndefined()
  })
})

describe('a decision on one permission', () => {
  it('grants what the permission needs, all the way down', () => {
    expect(withDecision({}, 'virtual-machines:control-console', 'allow')).toEqual({
      'virtual-machines:control-console': true,
      'virtual-machines:open-console': true,
      'virtual-machines:view': true
    })
  })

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

  it('denies one permission alone', () => {
    const denied = withDecision(fullPermissions, 'virtual-machines:delete', 'deny')
    expect(decisionOf(denied, 'virtual-machines:delete')).toBe('deny')
    expect(changedPermissions(fullPermissions, denied)).toEqual(['virtual-machines:delete'])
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

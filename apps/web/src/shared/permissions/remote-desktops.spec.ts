import { describe, expect, it } from 'vitest'
import { areaOf } from './access-areas'
import { allPermissionIds, defaultUserPermissions, fullPermissions, type PermissionMap } from './permissions'
import { remoteDesktopAbilities } from './remote-desktops'

const view: PermissionMap = { 'remote-desktops:view': true }
const nothing = { view: false, create: false, open: false }

describe('remote desktop permission ids', () => {
  it('are in their own area, granted by full permissions and never by default', () => {
    const ids = allPermissionIds.filter(id => id.startsWith('remote-desktops:'))
    expect(ids).toHaveLength(3)
    for (const id of ids) {
      expect(areaOf(id)).toBe('remote-desktops')
      expect(fullPermissions[id]).toBe(true)
      expect(defaultUserPermissions[id]).toBeUndefined()
    }
  })
})

describe('remoteDesktopAbilities', () => {
  it.each(['create', 'open'] as const)('%s needs its own permission and view', ability => {
    const own: PermissionMap = { [`remote-desktops:${ability}`]: true }
    expect(remoteDesktopAbilities(own, false)).toEqual(nothing)
    expect(remoteDesktopAbilities({ ...view, ...own }, false)).toEqual({ ...nothing, view: true, [ability]: true })
  })
})

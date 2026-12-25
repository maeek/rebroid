import { describe, expect, it } from 'vitest'
import {
  allPermissionIds,
  defaultUserPermissions,
  fullPermissions,
  permissionDefinitions,
  type PermissionMap
} from './permissions'
import { remoteDesktopAbilities } from './remote-desktops'

const view: PermissionMap = { 'remote-desktops:view': true }
const nothing = { view: false, create: false, open: false }
const everything = { view: true, create: true, open: true }

describe('remote desktop permission ids', () => {
  it('are in their own category, granted by full permissions and never by default', () => {
    const ids = allPermissionIds.filter(id => id.startsWith('remote-desktops:'))
    expect(ids).toHaveLength(3)
    for (const id of ids) {
      expect(permissionDefinitions.find(definition => definition.id === id)?.category).toBe('remote-desktops')
      expect(fullPermissions[id]).toBe(true)
      expect(defaultUserPermissions[id]).toBeUndefined()
    }
  })
})

describe('remoteDesktopAbilities', () => {
  it('grants nothing without permissions, and viewing alone', () => {
    expect(remoteDesktopAbilities({}, false)).toEqual(nothing)
    expect(remoteDesktopAbilities(view, false)).toEqual({ ...nothing, view: true })
  })

  it.each(['create', 'open'] as const)('%s needs its own permission and view', ability => {
    const own: PermissionMap = { [`remote-desktops:${ability}`]: true }
    expect(remoteDesktopAbilities(own, false)).toEqual(nothing)
    expect(remoteDesktopAbilities({ ...view, ...own }, false)).toEqual({ ...nothing, view: true, [ability]: true })
  })

  it('grants everything to full permissions, and to administrators without any', () => {
    expect(remoteDesktopAbilities(fullPermissions, false)).toEqual(everything)
    expect(remoteDesktopAbilities({}, true)).toEqual(everything)
  })
})

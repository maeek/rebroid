import { describe, expect, it } from 'vitest'
import { containerWorkspaceAbilities } from './container-workspaces'
import {
  allPermissionIds,
  defaultUserPermissions,
  fullPermissions,
  permissionDefinitions,
  type PermissionMap
} from './permissions'

const view: PermissionMap = { 'container-workspaces:view': true }
const nothing = { view: false, create: false, operate: false, open: false, control: false, changeIdleLimit: false }
const everything = { view: true, create: true, operate: true, open: true, control: true, changeIdleLimit: true }

describe('container workspace permission ids', () => {
  const ids = allPermissionIds.filter(id => id.startsWith('container-workspaces:'))

  it('are in their own category, granted by full permissions and never by default', () => {
    expect(ids).toHaveLength(6)
    for (const id of ids) {
      expect(permissionDefinitions.find(definition => definition.id === id)?.category).toBe('container-workspaces')
      expect(fullPermissions[id]).toBe(true)
      expect(defaultUserPermissions[id]).toBeUndefined()
    }
  })

  it('state a prerequisite in every other description', () => {
    for (const id of ids.filter(candidate => candidate !== 'container-workspaces:view')) {
      const definition = permissionDefinitions.find(candidate => candidate.id === id)
      expect(definition?.description).toMatch(/Requires (View containers|Open container screens)\.$/)
    }
  })
})

describe('containerWorkspaceAbilities', () => {
  it('grants nothing without permissions', () => {
    expect(containerWorkspaceAbilities({}, false)).toEqual(nothing)
  })

  it('grants viewing alone', () => {
    expect(containerWorkspaceAbilities(view, false)).toEqual({ ...nothing, view: true })
  })

  it.each(['create', 'operate', 'open'] as const)('%s needs its own permission and view', ability => {
    const own: PermissionMap = { [`container-workspaces:${ability}`]: true }
    expect(containerWorkspaceAbilities(own, false)).toEqual(nothing)
    expect(containerWorkspaceAbilities({ ...view, ...own }, false)).toEqual({ ...nothing, view: true, [ability]: true })
  })

  it('changing the idle limit needs its own permission and view', () => {
    const own: PermissionMap = { 'container-workspaces:change-idle-limit': true }
    expect(containerWorkspaceAbilities(own, false)).toEqual(nothing)
    expect(containerWorkspaceAbilities({ ...view, ...own }, false)).toEqual({
      ...nothing,
      view: true,
      changeIdleLimit: true
    })
  })

  it('control needs open', () => {
    const control: PermissionMap = { ...view, 'container-workspaces:control': true }
    expect(containerWorkspaceAbilities(control, false).control).toBe(false)
    expect(containerWorkspaceAbilities({ ...control, 'container-workspaces:open': true }, false).control).toBe(true)
  })

  it('grants everything to full permissions, and to administrators without any', () => {
    expect(containerWorkspaceAbilities(fullPermissions, false)).toEqual(everything)
    expect(containerWorkspaceAbilities({}, true)).toEqual(everything)
  })
})

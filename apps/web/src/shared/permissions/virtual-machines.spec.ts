import { describe, expect, it } from 'vitest'
import { areaOf } from './access-areas'
import {
  allPermissionIds,
  defaultUserPermissions,
  fullPermissions,
  type PermissionId,
  type PermissionMap
} from './permissions'
import { virtualMachineAbilities } from './virtual-machines'

const actionIds = {
  start: 'virtual-machines:start',
  stop: 'virtual-machines:stop',
  restart: 'virtual-machines:restart',
  changeAutostart: 'virtual-machines:change-autostart',
  editDetails: 'virtual-machines:edit-details',
  configureConsole: 'virtual-machines:configure-console',
  viewBackendDetails: 'virtual-machines:view-backend-details',
  openConsole: 'virtual-machines:open-console'
} as const satisfies Record<string, PermissionId>

const view: PermissionMap = { 'virtual-machines:view': true }

describe('virtual machine permission ids', () => {
  const vmIds = allPermissionIds.filter(id => id.startsWith('virtual-machines:'))

  it('lists every id in the virtual-machines area', () => {
    expect(vmIds).toEqual(
      expect.arrayContaining([
        'virtual-machines:view',
        ...Object.values(actionIds),
        'virtual-machines:control-console',
        'virtual-machines:sync-console-clipboard'
      ])
    )
    for (const id of vmIds) {
      expect(areaOf(id)).toBe('virtual-machines')
    }
  })

  it('grants all of them in full permissions and none by default', () => {
    for (const id of vmIds) {
      expect(fullPermissions[id]).toBe(true)
      expect(defaultUserPermissions[id]).toBeUndefined()
    }
  })
})

describe('virtualMachineAbilities', () => {
  it('grants nothing without permissions', () => {
    const abilities = virtualMachineAbilities({}, false)
    expect(Object.values({ ...abilities, console: undefined }).filter(value => value === true)).toEqual([])
    expect(abilities.console).toEqual({ control: false, clipboard: false })
  })

  it.each(Object.entries(actionIds))('%s needs its own id and view', (ability, id) => {
    const key = ability as keyof typeof actionIds
    expect(virtualMachineAbilities({ [id]: true }, false)[key]).toBe(false)
    expect(virtualMachineAbilities({ ...view, [id]: true }, false)[key]).toBe(true)
    expect(virtualMachineAbilities(view, false)[key]).toBe(false)
  })

  it('reports view on its own', () => {
    expect(virtualMachineAbilities(view, false).view).toBe(true)
    expect(virtualMachineAbilities({ 'virtual-machines:start': true }, false).view).toBe(false)
  })

  it('derives console capabilities from the console ids and requires view', () => {
    const console = {
      'virtual-machines:open-console': true,
      'virtual-machines:control-console': true,
      'virtual-machines:sync-console-clipboard': true
    } as const
    expect(virtualMachineAbilities(console, false).console).toEqual({ control: false, clipboard: false })
    expect(virtualMachineAbilities({ ...view, ...console }, false).console).toEqual({ control: true, clipboard: true })
    expect(virtualMachineAbilities({ ...view, 'virtual-machines:open-console': true }, false).console).toEqual({
      control: false,
      clipboard: false
    })
  })

  it('gives platform administrators every ability without permissions', () => {
    const abilities = virtualMachineAbilities({}, true)
    expect(abilities).toMatchObject({ view: true, ...Object.fromEntries(Object.keys(actionIds).map(k => [k, true])) })
    expect(abilities.console).toEqual({ control: true, clipboard: true })
  })

  it('gives full permissions every ability', () => {
    const abilities = virtualMachineAbilities(fullPermissions, false)
    expect(abilities).toEqual(virtualMachineAbilities({}, true))
  })
})

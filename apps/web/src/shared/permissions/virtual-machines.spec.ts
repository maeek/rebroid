import { describe, expect, it } from 'vitest'
import { fullPermissions, type PermissionId } from './permissions'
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

describe('virtualMachineAbilities', () => {
  it('grants nothing without permissions', () => {
    const abilities = virtualMachineAbilities({}, false)
    expect(Object.values({ ...abilities, console: undefined }).filter(value => value === true)).toEqual([])
    expect(abilities.console).toEqual({ control: false, clipboard: false })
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

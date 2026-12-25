import { describe, expect, it } from 'vitest'
import { machineConnectionAbilities } from './machine-connections'
import type { PermissionId } from './permissions'

const use: PermissionId[] = [
  'virtual-machines:view',
  'virtual-machines:open-console',
  'virtual-machines:control-console',
  'virtual-machines:sync-console-clipboard'
]
const abilities = (...ids: PermissionId[]) =>
  machineConnectionAbilities(Object.fromEntries(ids.map(id => [id, true])), false)

describe('machineConnectionAbilities', () => {
  it('lets whoever controls the console and shares its clipboard use them', () => {
    expect(abilities(...use)).toEqual({ use: true, manage: false, typeAddress: false })
  })

  it.each(use.slice(1))('is closed without %s', missing => {
    const all: PermissionId[] = [
      ...use,
      'virtual-machines:configure-console',
      'remote-desktops:view',
      'remote-desktops:create'
    ]
    expect(abilities(...all.filter(id => id !== missing))).toEqual({ use: false, manage: false, typeAddress: false })
  })

  it('takes the permission to configure the console to change them', () => {
    expect(abilities(...use, 'virtual-machines:configure-console')).toEqual({
      use: true,
      manage: true,
      typeAddress: false
    })
  })

  it('takes the permission to add remote desktops as well to type an address', () => {
    const create: PermissionId[] = ['remote-desktops:view', 'remote-desktops:create']
    expect(abilities(...use, 'virtual-machines:configure-console', ...create).typeAddress).toBe(true)
    expect(abilities(...use, ...create).typeAddress).toBe(false)
  })

  it('gives administrators everything', () => {
    expect(machineConnectionAbilities({}, true)).toEqual({ use: true, manage: true, typeAddress: true })
  })
})

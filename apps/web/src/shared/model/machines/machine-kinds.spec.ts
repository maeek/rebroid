import { describe, expect, it } from 'vitest'
import { addDeviceAction, resolveAddDeviceAccess } from '../applications/add-device-action'
import { availableMachineKinds, machineKinds, newMachineDestination } from './machine-kinds'
import type { PermissionMap } from '@/shared/permissions/permissions'

const ids = (access: Parameters<typeof availableMachineKinds>[0]) => availableMachineKinds(access).map(kind => kind.id)

describe('machine kinds', () => {
  it('offers each built kind only when its permission and feature allow it', () => {
    expect(ids({})).toEqual([])
    expect(ids({ android: true })).toEqual(['android'])
    expect(ids({ external: true })).toEqual(['external'])
    expect(ids({ android: true, external: true })).toEqual(['android', 'external'])
    expect(ids({ android: false, external: true })).toEqual(['external'])
    expect(ids({ 'virtual-machine': true })).toEqual(['virtual-machine'])
  })

  it('keeps kinds that are not built hidden even when permitted', () => {
    expect(machineKinds.filter(kind => !kind.built).map(kind => kind.id)).toEqual(['container'])
    expect(ids({ android: true, external: true, 'virtual-machine': true, container: true })).toEqual([
      'android',
      'external',
      'virtual-machine'
    ])
    expect(ids({ container: true })).toEqual([])
  })

  it('links New straight to a single kind, to the chooser for several, and nowhere for none', () => {
    expect(newMachineDestination(availableMachineKinds({}))).toBeNull()
    expect(newMachineDestination(availableMachineKinds({ android: true }))).toBe('/machines/new/android')
    expect(newMachineDestination(availableMachineKinds({ external: true }))).toBe('/machines/new/android?kind=external')
    expect(newMachineDestination(availableMachineKinds({ android: true, external: true }))).toBe('/machines/new')
    expect(newMachineDestination(availableMachineKinds({ android: true, container: true }))).toBe(
      '/machines/new/android'
    )
    expect(newMachineDestination(availableMachineKinds({ 'virtual-machine': true }))).toBe('/machines/new/vm')
    expect(newMachineDestination(availableMachineKinds({ android: true, 'virtual-machine': true }))).toBe(
      '/machines/new'
    )
  })

  it.each([
    [false, false, false, null],
    [true, false, false, '/machines/new/android'],
    [false, true, true, '/machines/new/android?kind=external'],
    [false, true, false, null],
    [true, true, true, '/machines/new'],
    [true, true, false, '/machines/new/android']
  ])('resolves access from permissions (create %s, enrol %s, feature %s)', (create, enrol, feature, href) => {
    const permissions = {
      'applications:create': create,
      'devices:enroll-external': enrol
    } satisfies PermissionMap
    const access = resolveAddDeviceAccess(permissions, feature)
    expect(addDeviceAction(access.canCreate, access.canEnroll)?.href ?? null).toBe(href)
  })
})

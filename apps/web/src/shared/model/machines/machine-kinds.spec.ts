import { describe, expect, it } from 'vitest'
import { addableKinds, newMachineDestination } from './machine-kinds'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { PermissionMap } from '@/shared/permissions/permissions'

const create: PermissionMap = { 'applications:create': true }
const enrol: PermissionMap = { 'devices:enroll-external': true }
const machines: PermissionMap = { 'virtual-machines:view': true, 'virtual-machines:create': true }
const containers: PermissionMap = { 'container-workspaces:view': true, 'container-workspaces:create': true }
const desktops: PermissionMap = { 'remote-desktops:view': true, 'remote-desktops:create': true }
const addable = (permissions: PermissionMap, off: FeatureFlagKey[] = [], isPlatformAdmin = false) =>
  addableKinds({ permissions, isPlatformAdmin }, feature => !off.includes(feature))

describe('machine kinds', () => {
  it('offers each kind only when its permission and feature allow it', () => {
    expect(addable({})).toEqual([])
    expect(addable(create)).toEqual(['android'])
    expect(addable(create, ['feature.android'])).toEqual([])
    expect(addable(enrol)).toEqual(['external'])
    expect(addable(enrol, ['feature.external-devices'])).toEqual([])
    expect(addable(machines)).toEqual(['virtual-machine'])
    expect(addable(machines, ['feature.virtual-machines'])).toEqual([])
    expect(addable(containers)).toEqual(['container-workspace'])
    expect(addable(containers, ['feature.container-workspaces'])).toEqual([])
    expect(addable(desktops)).toEqual(['remote-desktop'])
    expect(addable(desktops, ['feature.remote-desktops'])).toEqual([])
    expect(addable({ ...create, ...enrol, ...machines, ...containers, ...desktops })).toEqual([
      'android',
      'virtual-machine',
      'container-workspace',
      'remote-desktop',
      'external'
    ])
  })

  it('lets administrators add machines that are no devices, and others only with both permissions', () => {
    expect(addable({}, [], true)).toEqual(['virtual-machine', 'container-workspace', 'remote-desktop'])
    expect(addable({ 'virtual-machines:create': true })).toEqual([])
    expect(addable({ 'virtual-machines:view': true })).toEqual([])
    expect(addable({ 'container-workspaces:create': true })).toEqual([])
    expect(addable({ 'container-workspaces:view': true })).toEqual([])
    expect(addable({ 'remote-desktops:create': true })).toEqual([])
    expect(addable({ 'remote-desktops:view': true })).toEqual([])
  })

  it('links New straight to a single kind, to the chooser for several, and nowhere for none', () => {
    expect(newMachineDestination([])).toBeNull()
    expect(newMachineDestination(['android'])).toBe('/machines/new/android')
    expect(newMachineDestination(['external'])).toBe('/machines?connect=external')
    expect(newMachineDestination(['virtual-machine'])).toBe('/machines/new/vm')
    expect(newMachineDestination(['container-workspace'])).toBe('/machines/new/container')
    expect(newMachineDestination(['remote-desktop'])).toBe('/machines/new/remote')
    expect(newMachineDestination(['android', 'external'])).toBe('/machines/new')
    expect(newMachineDestination(['android', 'virtual-machine'])).toBe('/machines/new')
  })
})

import { describe, expect, it } from 'vitest'
import { addableKinds } from './machine-kinds'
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
})

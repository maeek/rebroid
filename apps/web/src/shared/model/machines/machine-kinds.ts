import { pagePath, withQuery } from '@/shared/navigation/path'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { FeatureCheck } from '@/shared/navigation/area'
import type { Route } from 'next'

export type MachineKindId = 'android' | 'external' | 'virtual-machine'

export type MachineAccount = { permissions: PermissionMap; isPlatformAdmin: boolean }

type MachineKind = {
  feature: FeatureFlagKey
  /** Where adding one starts. */
  newHref: Route
  /** Permission only; `addableKinds` adds the feature. */
  mayAdd: (account: MachineAccount) => boolean
}

/** Every kind of machine, in the order the New chooser shows them. */
export const machineKinds: Record<MachineKindId, MachineKind> = {
  android: {
    feature: 'feature.android',
    newHref: pagePath('/machines/new/android'),
    mayAdd: account => hasPermission(account.permissions, 'applications:create')
  },
  'virtual-machine': {
    feature: 'feature.virtual-machines',
    newHref: pagePath('/machines/new/vm'),
    mayAdd: account => virtualMachineAbilities(account.permissions, account.isPlatformAdmin).create
  },
  external: {
    feature: 'feature.external-devices',
    // Opens the Connect existing device dialog over the inventory.
    newHref: withQuery(pagePath('/machines'), { connect: 'external' }),
    mayAdd: account => hasPermission(account.permissions, 'devices:enroll-external')
  }
}

export const enabledKinds = (kinds: readonly MachineKindId[], enabled: FeatureCheck) =>
  kinds.filter(id => enabled(machineKinds[id].feature))

/** The kinds an account may add now. */
export const addableKinds = (account: MachineAccount, enabled: FeatureCheck) =>
  enabledKinds(Object.keys(machineKinds) as MachineKindId[], enabled).filter(id => machineKinds[id].mayAdd(account))

/** The New destination: the kind itself when only one is offered, the chooser when several are, null when none. */
export const newMachineDestination = (kinds: readonly MachineKindId[]) => {
  if (kinds.length === 0) return null
  return kinds.length === 1 ? machineKinds[kinds[0]].newHref : pagePath('/machines/new')
}

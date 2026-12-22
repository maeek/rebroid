import { pagePath, withQuery } from '@/shared/navigation/path'
import type { ShellUser } from '@/shared/contracts/shell-user'
import type { FeatureCheck } from '@/shared/navigation/area'
import type { Route } from 'next'

export type MachineKindId = 'android' | 'external' | 'virtual-machine' | 'container'

export const newMachineHref = pagePath('/machines/new')
export const newVirtualMachineHref = pagePath('/machines/new/vm')
/** Where connecting a phone starts; it opens the Connect existing device dialog over the inventory. */
export const connectExternalDeviceHref = withQuery(pagePath('/machines'), { connect: 'external' })

export type MachineKind = { id: MachineKindId; built: true; href: Route }

/**
 * Every kind of machine the New chooser can offer. A kind that is not built stays hidden whatever the account may do,
 * so its phase only has to flip `built` and supply its route.
 */
export const machineKinds: readonly (MachineKind | { id: MachineKindId; built: false })[] = [
  { id: 'android', href: pagePath('/machines/new/android'), built: true },
  { id: 'external', href: connectExternalDeviceHref, built: true },
  { id: 'virtual-machine', href: newVirtualMachineHref, built: true },
  { id: 'container', built: false }
]

/** Whether each kind is allowed now: the create or enrol permission held and the kind's feature effective. */
export type MachineKindAccess = Partial<Record<MachineKindId, boolean>>

/** The kinds to offer: built, enabled and permitted, in registry order. */
export const availableMachineKinds = (access: MachineKindAccess): MachineKind[] =>
  machineKinds.filter((kind): kind is MachineKind => kind.built && access[kind.id] === true)

/** The kinds the signed-in account may add now. */
export const addableMachineKinds = (user: ShellUser, enabled: FeatureCheck) =>
  availableMachineKinds({
    android: enabled('feature.android') && user.canCreateApp,
    external: enabled('feature.external-devices') && user.canEnrollExternalDevices,
    'virtual-machine': enabled('feature.virtual-machines') && user.canCreateVirtualMachines
  })

/** The New destination: the kind itself when only one is offered, the chooser when several are, null when none. */
export const newMachineDestination = (kinds: readonly MachineKind[]) => {
  if (kinds.length === 0) return null
  if (kinds.length === 1) return kinds[0].href
  return newMachineHref
}

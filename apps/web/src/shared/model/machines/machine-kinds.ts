export type MachineKindId = 'android' | 'external' | 'virtual-machine' | 'container'

export const newMachineHref = '/machines/new'
export const newVirtualMachineHref = '/machines/new/vm'
/** Where connecting a phone starts; it opens the Connect existing device dialog over the inventory. */
export const connectExternalDeviceHref = '/machines/new/android?kind=external'

/**
 * Every kind of machine the New chooser can offer. A kind that is not built stays hidden whatever the account may do,
 * so its phase only has to flip `built` and supply its route.
 */
export const machineKinds = [
  { id: 'android', href: '/machines/new/android', built: true },
  { id: 'external', href: connectExternalDeviceHref, built: true },
  { id: 'virtual-machine', href: newVirtualMachineHref, built: true },
  { id: 'container', href: '/machines/new/container', built: false }
] as const satisfies readonly { id: MachineKindId; href: string; built: boolean }[]

export type MachineKind = (typeof machineKinds)[number]

/** Whether each kind is allowed now: the create or enrol permission held and the kind's feature effective. */
export type MachineKindAccess = Partial<Record<MachineKindId, boolean>>

/** The kinds to offer: built, enabled and permitted, in registry order. */
export const availableMachineKinds = (access: MachineKindAccess): MachineKind[] =>
  machineKinds.filter(kind => kind.built && access[kind.id] === true)

/** The New destination: the kind itself when only one is offered, the chooser when several are, null when none. */
export const newMachineDestination = (kinds: readonly MachineKind[]) => {
  if (kinds.length === 0) return null
  if (kinds.length === 1) return kinds[0].href
  return newMachineHref
}

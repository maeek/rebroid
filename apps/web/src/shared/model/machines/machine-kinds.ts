import { android } from '@/shared/capabilities/android'
import { containerWorkspaces } from '@/shared/capabilities/container-workspaces'
import { remoteDesktops } from '@/shared/capabilities/remote-desktops'
import { virtualMachines } from '@/shared/capabilities/virtual-machines'
import { pagePath } from '@/shared/navigation/path'
import type * as capabilities from '@/shared/capabilities'
import type { MachineAccount, MachineKind } from '@/shared/capabilities/definition'
import type { FeatureCheck } from '@/shared/navigation/area'
import type { Route } from 'next'

export type MachineKindId = capabilities.MachineKindId
export type { MachineAccount }

/**
 * Every kind of machine. The capabilities are imported one by one, because the server uses this file and their index
 * brings client components along. Leaving out a kind that the index has is a type error.
 */
export const machineKinds: Record<MachineKindId, MachineKind> = {
  ...android.machineKinds,
  ...virtualMachines.machineKinds,
  ...containerWorkspaces.machineKinds,
  ...remoteDesktops.machineKinds
}

/** In the order the New chooser shows them. */
const machineKindIds = (Object.keys(machineKinds) as MachineKindId[]).toSorted(
  (left, right) => machineKinds[left].order - machineKinds[right].order
)

export const enabledKinds = (kinds: readonly MachineKindId[], enabled: FeatureCheck) =>
  kinds.filter(id => enabled(machineKinds[id].feature))

/** The kinds an account may add now. */
export const addableKinds = (account: MachineAccount, enabled: FeatureCheck) =>
  enabledKinds(machineKindIds, enabled).filter(id => machineKinds[id].mayAdd(account))

/**
 * The New destination: the kind itself when only one is offered, the chooser when several are, null when none. Remote
 * desktops alone still need the chooser, for the protocol.
 */
export const newMachineDestination = (kinds: readonly MachineKindId[]): Route | null => {
  if (kinds.length === 0) return null
  return kinds.length === 1 ? machineKinds[kinds[0]].newHref : pagePath('/machines/new')
}

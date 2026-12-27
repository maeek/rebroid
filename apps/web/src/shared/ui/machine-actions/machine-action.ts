import type { ReactNode } from 'react'
import type { Icon } from '@tabler/icons-react'
import type { Route } from 'next'

/** The groups of a machine's menu, in the order they are shown. A line parts the last one from the others. */
const machineActionGroupIds = ['open', 'power', 'edit', 'danger'] as const
export type MachineActionGroupId = (typeof machineActionGroupIds)[number]

/** One entry of a machine's menu: a page to go to, or something to do. */
export type MachineAction = {
  id: string
  label: string
  icon: Icon
  disabled?: boolean
} & ({ href: Route; onSelect?: undefined } | { onSelect: () => void; href?: undefined })

export type MachineActionGroup = { id: MachineActionGroupId; actions: readonly MachineAction[] }

/** The one action that fits the state of a machine. Its page and its tile show it as a button. */
export type MachinePrimaryAction = {
  id: string
  label: string
  icon: Icon
  /** `primary` for what turns the machine on, and `secondary` for what turns it off. */
  variant: 'primary' | 'secondary'
  pending: boolean
  pendingLabel: string
  disabled: boolean
  onSelect: () => void
}

export type MachineActionOptions = {
  /** On the machine's own page: without the entries that open it and without the action its heading has as a button. */
  page?: boolean
}

/** What the hook of each kind of machine returns. One hook serves a whole list of them. */
export type MachineActions<Machine, Abilities, Options extends MachineActionOptions = MachineActionOptions> = {
  groupsFor: (machine: Machine, abilities: Abilities, options?: Options) => MachineActionGroup[]
  primaryFor: (machine: Machine, abilities: Abilities, options?: Options) => MachinePrimaryAction | null
  /** Render it once, outside the menus: a menu unmounts when it closes. */
  dialogs: ReactNode
}

type Groups = Partial<Record<MachineActionGroupId, readonly (MachineAction | null | false | undefined)[]>>

/** The groups in their order, without the actions that do not apply and without empty groups. */
export const machineActionGroups = (groups: Groups): MachineActionGroup[] =>
  machineActionGroupIds.flatMap(id => {
    const actions = (groups[id] ?? []).filter(action => !!action)
    return actions.length > 0 ? [{ id, actions }] : []
  })

/** Puts actions that belong to the place of a menu, such as Select, at the end of a group. */
export const withMachineActions = (
  groups: readonly MachineActionGroup[],
  id: MachineActionGroupId,
  extra: readonly (MachineAction | null | false | undefined)[]
): MachineActionGroup[] => {
  const all = Object.fromEntries(groups.map(group => [group.id, group.actions])) as Groups
  return machineActionGroups({ ...all, [id]: [...(all[id] ?? []), ...extra] })
}

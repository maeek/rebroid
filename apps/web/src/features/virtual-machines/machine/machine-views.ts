import {
  virtualMachineViewHref,
  virtualMachineViews,
  type VirtualMachineView
} from '@/shared/model/machines/virtual-machine-links'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

/** Whether the account may reach the files of a machine. It takes what a screen takes that Rebroid cannot filter. */
export const mayReachFiles = ({ openConsole, console }: VirtualMachineAbilities) =>
  openConsole && console.control && console.clipboard

/**
 * The sections an account may open. XML, Hardware, Health and Recovery need backend details; Snapshots its own
 * permission; Workflows the feature and the permission to run them.
 */
export const machineViewsFor = (
  abilities: VirtualMachineAbilities,
  isAdmin: boolean,
  workflows: boolean
): VirtualMachineView[] =>
  virtualMachineViews.filter(view => {
    if (view === 'files') return mayReachFiles(abilities)
    if (view === 'console') return abilities.openConsole || abilities.configureConsole
    if (view === 'hardware' || view === 'xml' || view === 'recovery' || view === 'health') {
      return abilities.viewBackendDetails
    }
    if (view === 'snapshots') return abilities.manageSnapshots
    if (view === 'workflows') return workflows
    if (view === 'activity') return isAdmin
    return true
  })

type MachineViewer = { isAdmin: boolean; userId?: string }

/** Whether the machine is the viewer's own. Only administrators see machines of others. */
export const isOwnMachine = ({ ownerUserId }: { ownerUserId: string | null }, { isAdmin, userId }: MachineViewer) =>
  !isAdmin || ownerUserId === userId

/** The Workflows tab, for a viewer who finds the runs of the machine there. */
export const machineWorkflowsHref = (
  machine: { hostId: string; uuid: string; ownerUserId: string | null },
  views: readonly VirtualMachineView[],
  viewer: MachineViewer
) =>
  views.includes('workflows') && isOwnMachine(machine, viewer)
    ? virtualMachineViewHref(machine.hostId, machine.uuid, 'workflows')
    : undefined

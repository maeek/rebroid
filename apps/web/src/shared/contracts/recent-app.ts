import type { ContainerActionTarget } from './container-workspaces'
import type { ExternalDevice } from './external-device'
import type { RemoteDesktop } from './remote-desktops'
import type { VirtualMachineActionTarget, VirtualMachineSummary } from './virtual-machines'
import type { ContainerWorkspaceCondition } from '@/shared/model/machines/container-workspace'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import type { RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { Route } from 'next'

/** A machine that is no device, as its own page has it, and what the viewer may do with it. Its menu needs both. */
type RecentMachineTarget =
  | { kind: 'vm'; target: VirtualMachineActionTarget; abilities: VirtualMachineAbilities }
  | { kind: 'container'; target: ContainerActionTarget; abilities: ContainerWorkspaceAbilities }
  /** `available` says whether the deployment has the relay that connections go through. */
  | { kind: 'remote'; target: RemoteDesktop; abilities: RemoteDesktopAbilities; available: boolean }

export type RecentApp = {
  id: string
  name: string
  href?: Route
  connectionHref?: Route
  kindLabel?: string
  /** Set for external devices, which show their connection instead of a virtual device's status. */
  external?: { state: ExternalDevice['connection']['state']; transport: ExternalDevice['transport'] }
  /** Set for virtual machines: their record's icon and colour, and the state their host last reported. */
  vm?: {
    hostId: string
    uuid: string
    hostName: string
    icon: string | null
    color?: string | null
    state: VirtualMachineSummary['state']
    stateReason: VirtualMachineSummary['stateReason']
    stale: boolean
    /** Whether the viewer may see what the machine's screen shows. */
    canViewScreen: boolean
  }
  /** Set for remote desktops, whose state Rebroid does not know. */
  remote?: { protocol: string; address: string; color?: string | null }
  /** Set for container workspaces: the app or desktop they run and what they are doing. */
  workspace?: {
    imageId: string
    color?: string | null
    condition: ContainerWorkspaceCondition
    /** Whether the viewer may see what its screen shows. */
    canViewScreen?: boolean
  }
  /** Set with `vm`, `workspace` and `remote`: what the entry's menu acts on. */
  machine?: RecentMachineTarget
  /** Configured or reported screen size, which sets the frame shape before a preview is captured. */
  displaySize?: { width: number; height: number } | null
  icon?: string | null
  openedAt: number
  status?: 'provisioning' | 'running' | 'stopped' | 'error' | 'removing' | 'removed'
  /** The state's stable id from `getAppStatusKey`, which the UI translates; `statusLabel` is the English fallback. */
  statusKey?: string | null
  statusLabel?: string | null
  ownerDisplayName?: string | null
  canStart?: boolean
  canStop?: boolean
  canDelete?: boolean
  /** Whether a delete takes the saved profile data with it. */
  deleteRemovesData?: boolean
  canClone?: boolean
  canViewSnapshot?: boolean
}

import type { ExternalDevice } from './external-device'
import type { VirtualMachineSummary } from './virtual-machines'
import type { ContainerWorkspaceCondition } from '@/shared/model/machines/container-workspace'
import type { Route } from 'next'

export type RecentApp = {
  id: string
  name: string
  href?: Route
  connectionHref?: Route
  kindLabel?: string
  /** Set for external devices, which show their connection instead of a virtual device's status. */
  external?: { state: ExternalDevice['connection']['state']; transport: ExternalDevice['transport'] }
  /** Set for virtual machines: their record's icon and the state their host last reported. */
  vm?: {
    hostId: string
    uuid: string
    hostName: string
    icon: string | null
    state: VirtualMachineSummary['state']
    stateReason: VirtualMachineSummary['stateReason']
    stale: boolean
    /** Whether the viewer may see what the machine's screen shows. */
    canViewScreen: boolean
  }
  /** Set for remote desktops, whose state Rebroid does not know. */
  remote?: { protocol: string; address: string }
  /** Set for container workspaces: the app or desktop they run and what they are doing. */
  workspace?: { imageId: string; condition: ContainerWorkspaceCondition }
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
  canClone?: boolean
  canViewSnapshot?: boolean
}

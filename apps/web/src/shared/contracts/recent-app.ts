import type { ExternalDevice } from './external-device'

export type RecentApp = {
  id: string
  name: string
  href?: string
  connectionHref?: string
  kindLabel?: string
  /** Set for external devices, which show their connection instead of a virtual device's status. */
  external?: { state: ExternalDevice['connection']['state']; transport: ExternalDevice['transport'] }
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

import { getAppStatusTone } from '@/shared/model/applications/app-status-label'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import type { RecentApp } from '@/shared/contracts/recent-app'

/** A device's state, drawn by the shared machine state badge. */
export const AppStatusIndicator = ({
  status,
  statusKey,
  label,
  variant = 'label',
  className
}: {
  status: NonNullable<RecentApp['status']>
  /** The state's id from `getAppStatusKey`, which sets the tone (a stopping app is shown as busy). */
  statusKey?: string | null
  label: string
  variant?: 'label' | 'icon' | 'dot' | 'text'
  className?: string
}) => (
  <MachineStateBadge
    tone={getAppStatusTone(status, statusKey)}
    label={label}
    variant={variant}
    className={className}
  />
)

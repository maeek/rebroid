import { cn } from '@/lib/utils'
import { securityAuditStatusOrder } from '@/shared/model/platform/security-audit-score'
import type { SecurityAuditStatus } from '@/shared/contracts/security-audit'

/** The fill of each status in the bar and its legend. */
export const securityAuditStatusFill: Record<SecurityAuditStatus, string> = {
  attention: 'bg-danger',
  review: 'bg-warning',
  unknown: 'bg-foreground-muted/45',
  in_place: 'bg-success'
}

/** How the results of the security audit divide, most urgent first. Decorative: say the same in words beside it. */
export const SecurityAuditBar = ({
  counts,
  className
}: {
  counts: Record<SecurityAuditStatus, number>
  className?: string
}) => (
  <span
    aria-hidden
    className={cn('flex gap-0.5 overflow-hidden rounded-full', className)}
  >
    {securityAuditStatusOrder
      .filter(status => counts[status] > 0)
      .map(status => (
        <span
          key={status}
          className={cn('h-full min-w-1.5', securityAuditStatusFill[status])}
          style={{ flexGrow: counts[status], flexBasis: 0 }}
        />
      ))}
  </span>
)

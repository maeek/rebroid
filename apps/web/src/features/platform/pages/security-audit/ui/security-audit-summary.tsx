'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { countSecurityAuditStatuses, securityAuditStatusTone } from '../model/security-audit-presentation'
import type { SecurityAuditCheck, SecurityAuditStatus } from '@/shared/contracts/security-audit'

const summaryOrder: readonly SecurityAuditStatus[] = ['attention', 'review', 'unknown', 'in_place']

export const SecurityAuditSummary = ({
  checks,
  checkedAt
}: {
  checks: readonly SecurityAuditCheck[]
  checkedAt: string
}) => {
  const t = useTranslations('platformSecurityAudit.summary')
  const counts = countSecurityAuditStatuses(checks)
  return (
    <div className='flex flex-wrap items-center gap-x-4 gap-y-2'>
      <ul
        className='flex flex-wrap gap-2'
        aria-label={t('label')}
      >
        {summaryOrder.map(status =>
          counts[status] > 0 ? (
            <li key={status}>
              <Badge variant={securityAuditStatusTone[status]}>{t(status, { count: counts[status] })}</Badge>
            </li>
          ) : null
        )}
      </ul>
      <p className='text-xs text-foreground-muted'>{t('checkedAt', { time: checkedAt })}</p>
    </div>
  )
}

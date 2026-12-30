'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import {
  countSecurityAuditStatuses,
  securityAuditRisk,
  securityAuditRiskTone,
  securityAuditStatusOrder
} from '@/shared/model/platform/security-audit-score'
import { SecurityAuditBar, securityAuditStatusFill } from '@/shared/ui/platform/security-audit-bar'
import { SettingsBlock } from '@/shared/ui/settings/settings-layout'
import type { SecurityAuditCheck } from '@/shared/contracts/security-audit'

export const SecurityAuditSummary = ({
  checks,
  checkedAt
}: {
  checks: readonly SecurityAuditCheck[]
  checkedAt: string
}) => {
  const t = useTranslations('platformSecurityAudit.summary')
  const counts = countSecurityAuditStatuses(checks)
  const { score, level } = securityAuditRisk(checks)
  return (
    <SettingsBlock className='grid gap-3'>
      <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-2'>
        <div className='flex items-baseline gap-2'>
          <span className='text-sm font-medium'>{t('score')}</span>
          <span className='text-2xl font-medium tabular-nums'>{score}</span>
          <span className='text-xs text-foreground-muted'>{t('outOf')}</span>
        </div>
        <Badge variant={securityAuditRiskTone[level]}>{t(`level.${level}`)}</Badge>
      </div>
      <div
        role='img'
        aria-label={t('barLabel', { score: String(score), level: t(`level.${level}`) })}
      >
        <SecurityAuditBar
          counts={counts}
          className='h-3 w-full'
        />
      </div>
      <ul
        className='flex flex-wrap gap-x-4 gap-y-1.5'
        aria-label={t('label')}
      >
        {securityAuditStatusOrder.map(status => (
          <li
            key={status}
            className='inline-flex items-center gap-1.5 text-xs text-foreground-muted'
          >
            <span
              aria-hidden
              className={cn('size-2.5 rounded-full', securityAuditStatusFill[status])}
            />
            {t(status, { count: counts[status] })}
          </li>
        ))}
      </ul>
      <p className='text-xs text-foreground-muted'>{t('checkedAt', { time: checkedAt })}</p>
    </SettingsBlock>
  )
}

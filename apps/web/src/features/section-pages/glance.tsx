'use client'

import type { ReactNode } from 'react'
import { IconAlertTriangle, IconCircleCheck } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { usageTone } from '@/components/ui/meter'
import { Ring } from '@/components/ui/progress-ring'
import { Skeleton } from '@/components/ui/skeleton'
import { useMinuteClock } from '@/hooks/use-minute-clock'
import { useCatalogLabel } from '@/i18n/catalog'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { serviceHealthState, type DisplayServiceHealth } from '@/shared/model/diagnostics/service-health'
import {
  countSecurityAuditStatuses,
  securityAuditRisk,
  securityAuditRiskTone
} from '@/shared/model/platform/security-audit-score'
import { SecurityAuditBar } from '@/shared/ui/platform/security-audit-bar'
import type { SecurityAuditCheck } from '@/shared/contracts/security-audit'

const signs = {
  success: { Icon: IconCircleCheck, className: 'text-success' },
  warning: { Icon: IconAlertTriangle, className: 'text-warning' },
  danger: { Icon: IconAlertTriangle, className: 'text-danger' }
} as const

/** The most important thing about a page, in one or two short lines. `tone` only where it reports a state. */
export const Glance = ({
  value,
  detail,
  tone,
  graphic
}: {
  value: ReactNode
  detail?: ReactNode
  tone?: keyof typeof signs
  graphic?: ReactNode
}) => {
  const sign = tone && signs[tone]
  return (
    <span className='flex max-w-full min-w-0 items-center gap-3 sm:text-right'>
      <span className='grid min-w-0 gap-0.5 tabular-nums'>
        <span className='flex min-w-0 items-center gap-1.5 text-sm sm:justify-end'>
          {sign ? (
            <sign.Icon
              aria-hidden
              className={cn('size-4 shrink-0', sign.className)}
            />
          ) : null}
          <span className='truncate'>{value}</span>
        </span>
        {detail ? <span className='truncate text-xs text-foreground-muted'>{detail}</span> : null}
      </span>
      {graphic}
    </span>
  )
}

export const GlancePlaceholder = () => (
  <Skeleton
    as='span'
    className='block h-5 w-24'
  />
)

/** The state of a service, or of the whole system with how many of its parts have a problem. */
export const HealthGlance = ({
  status,
  problems = 0
}: {
  status: DisplayServiceHealth['status']
  problems?: number
}) => {
  const t = useTranslations('sectionGlances.health')
  const state = useTranslations('sharedModel.serviceHealth')
  const { tone } = serviceHealthState({ ok: status === 'healthy', status, message: '' })
  return (
    <Glance
      value={state(status)}
      detail={problems > 0 ? t('problems', { count: problems }) : undefined}
      tone={tone === 'neutral' ? undefined : tone}
    />
  )
}

/** How long ago or until something is, once the browser knows the time. */
const useWhen = (at: string | null) => {
  const { relativeTime } = useFormatters()
  const now = useMinuteClock()
  return at !== null && now !== null ? relativeTime(at, now) : undefined
}

export const MaintenanceGlance = ({
  failed,
  next
}: {
  failed: number
  next: { key: string | null; name: string; at: string } | null
}) => {
  const t = useTranslations('sectionGlances.maintenanceTasks')
  const label = useCatalogLabel()
  const when = useWhen(next?.at ?? null)
  if (next && !when) return <GlancePlaceholder />
  const nextRun = when ? t('next', { when }) : undefined
  if (failed > 0)
    return (
      <Glance
        value={t('failed', { count: failed })}
        detail={nextRun}
        tone='warning'
      />
    )
  if (!nextRun) return null
  return (
    <Glance
      value={nextRun}
      detail={next?.key ? label('maintenanceTask', next.key, next.name) : next?.name}
    />
  )
}

export const BackupsGlance = ({ state, lastAt }: { state: 'running' | 'failed' | 'idle'; lastAt: string | null }) => {
  const t = useTranslations('sectionGlances.backups')
  const when = useWhen(lastAt)
  if (lastAt && !when) return <GlancePlaceholder />
  const last = when ? t('last', { when }) : undefined
  if (state === 'idle') return last ? <Glance value={last} /> : null
  return (
    <Glance
      value={t(state)}
      detail={last}
      tone={state === 'failed' ? 'warning' : undefined}
    />
  )
}

/** How full a disk or a storage pool is. `short` when it is too full for new work, whatever its share. */
export const SpaceGlance = ({
  freeBytes,
  totalBytes,
  short = false,
  detail
}: {
  freeBytes: number
  totalBytes: number
  short?: boolean
  /** In place of how much is used. */
  detail?: string
}) => {
  const t = useTranslations('platformStorage.disks')
  const { bytes } = useFormatters()
  const amount = (value: number) => bytes(value, { precision: 'compact' })
  const usedBytes = Math.max(0, totalBytes - freeBytes)
  const share = totalBytes > 0 ? usedBytes / totalBytes : 0
  return (
    <Glance
      value={t('free', { free: amount(freeBytes) })}
      detail={detail ?? t('used', { used: amount(usedBytes), total: amount(totalBytes) })}
      graphic={
        <Ring
          value={share}
          tone={short ? 'danger' : usageTone(share)}
          size={40}
          className='max-sm:order-first'
        />
      }
    />
  )
}

/** The risk score, over how the results divide. */
export const SecurityAuditGlance = ({ checks }: { checks: readonly Pick<SecurityAuditCheck, 'status'>[] }) => {
  const t = useTranslations('platformSecurityAudit.summary')
  const { score, level } = securityAuditRisk(checks)
  const risk = t(`level.${level}`)
  return (
    <span className='grid w-32 gap-1.5'>
      <span className='sr-only'>{t('barLabel', { score: String(score), level: risk })}</span>
      <span
        aria-hidden
        className='flex items-baseline justify-between gap-2'
      >
        <span className='truncate text-xs text-foreground-muted'>{risk}</span>
        <span
          className={cn(
            'text-base/5 font-medium tabular-nums',
            securityAuditRiskTone[level] === 'danger' && 'text-danger'
          )}
        >
          {score}
        </span>
      </span>
      <SecurityAuditBar
        counts={countSecurityAuditStatuses(checks)}
        className='h-1.5 w-full'
      />
    </span>
  )
}

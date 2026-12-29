'use client'

import { createContext, useContext, useEffect, useMemo, type ComponentType } from 'react'
import { IconAlertTriangle, IconChevronRight, IconCircleX, IconInfoCircle } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { isSupportedLocale, sourceLocale } from '@/i18n/locales'
import { getBff } from '@/lib/http/bff'
import { cn } from '@/lib/utils'
import { useAlertText } from '@/shared/model/alerts/alert-text'
import { activeBackupJob } from '@/shared/model/backups/backup-presentation'
import { useBackupPresentation } from '@/shared/ui/backups/use-backup-presentation'
import { buildOverviewAlerts, type OverviewAlert, type OverviewAlertTone } from '../model/overview-alerts'
import type { OverviewAlertInputs } from '@/shared/contracts/overview-alerts'

export const overviewAlertsQueryKey = ['platform', 'overview-alerts'] as const
export const overviewAlertsId = 'overview-alerts'

/** Problems the status line counts: warnings and failures, not work in progress. */
export type OverviewAlertSummary = { issues: number; tone: 'danger' | 'warning' | null }

const OverviewAlertSummaryContext = createContext<(summary: OverviewAlertSummary) => void>(() => undefined)
export const OverviewAlertSummaryProvider = OverviewAlertSummaryContext.Provider

const summarize = (alerts: readonly OverviewAlert[]): OverviewAlertSummary => {
  const issues = alerts.filter(alert => alert.tone !== 'info')
  let tone: OverviewAlertSummary['tone'] = null
  if (issues.some(alert => alert.tone === 'danger')) tone = 'danger'
  else if (issues.length > 0) tone = 'warning'
  return { issues: issues.length, tone }
}

const icons: Record<OverviewAlertTone, ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  danger: IconCircleX,
  warning: IconAlertTriangle,
  info: IconInfoCircle
}
const iconTones: Record<OverviewAlertTone, string> = {
  danger: 'text-danger',
  warning: 'text-warning',
  info: 'text-primary'
}
const AlertRow = ({ alert }: { alert: OverviewAlert }) => {
  const t = useTranslations('platformPages.overview.alerts')
  const Icon = icons[alert.tone]
  return (
    <li>
      <Link
        href={alert.href}
        className='group -mx-2 flex min-h-12 min-w-0 items-start gap-3 rounded-control px-2 py-2.5 transition-colors hover:bg-control-hover'
      >
        <Icon
          aria-hidden
          className={cn('mt-0.5 size-4 shrink-0', iconTones[alert.tone])}
        />
        <span className='grid min-w-0 flex-1 gap-0.5'>
          <span className='sr-only'>{t('tonePrefix', { tone: alert.tone })}</span>
          <span className='text-sm font-medium wrap-anywhere'>{alert.title}</span>
          {alert.detail ? (
            <span className='line-clamp-2 text-xs leading-5 wrap-anywhere text-foreground-muted'>{alert.detail}</span>
          ) : null}
          {alert.progress != null ? (
            <span
              aria-hidden
              className='mt-1.5 block h-1 overflow-hidden rounded-full bg-surface-band'
            >
              <span
                className='block h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none'
                style={{ width: `${Math.max(alert.progress, 2)}%` }}
              />
            </span>
          ) : null}
        </span>
        <IconChevronRight
          aria-hidden
          className='mt-0.5 size-4 shrink-0 text-foreground-muted transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none'
        />
      </Link>
    </li>
  )
}

const OverviewAlertsList = ({ alerts }: { alerts: readonly OverviewAlert[] }) => {
  const t = useTranslations('platformPages.overview.alerts')
  return (
    <Section
      surface='panel'
      title={alerts.some(alert => alert.tone !== 'info') ? t('needsAttention') : t('inProgress')}
      className='min-w-0 scroll-mt-4 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300'
      contentClassName='gap-0'
      titleClassName='items-center'
      headingSpacing='compact'
    >
      <ul className='grid gap-1'>
        {alerts.map(alert => (
          <AlertRow
            key={alert.id}
            alert={alert}
          />
        ))}
      </ul>
    </Section>
  )
}

/**
 * Platform alerts for administrators. The server streams the first read in, so the rest of Overview never waits
 * for it; the list then polls on its own. Nothing renders while all is well.
 */
export const OverviewAlerts = ({ initialInputs }: { initialInputs: OverviewAlertInputs | null }) => {
  const reportSummary = useContext(OverviewAlertSummaryContext)
  const t = useTranslations('platformPages.overview.alerts')
  const egress = useTranslations('platformEgressGateways')
  const activeLocale = useLocale()
  const locale = isSupportedLocale(activeLocale) ? activeLocale : sourceLocale
  const alertText = useAlertText()
  const backupPresentation = useBackupPresentation()
  const { data } = useQuery({
    queryKey: overviewAlertsQueryKey,
    queryFn: ({ signal }) => getBff<OverviewAlertInputs>('/api/bff/platform/alerts', signal),
    initialData: initialInputs ?? undefined,
    initialDataUpdatedAt: initialInputs ? Date.parse(initialInputs.collectedAt) : undefined,
    // A running backup moves quickly; everything else is checked twice a minute.
    refetchInterval: query =>
      query.state.data?.backupJobs && activeBackupJob(query.state.data.backupJobs) ? 5000 : 30_000
  })
  // Measured against when the inputs were read, so the server and the browser render the same list.
  const alerts = useMemo(
    () =>
      data
        ? buildOverviewAlerts(data, Date.parse(data.collectedAt), {
            t,
            egress,
            locale,
            alertText,
            backupProgress: backupPresentation.jobProgressText
          })
        : [],
    [data, t, egress, locale, alertText, backupPresentation]
  )
  const summary = summarize(alerts)

  useEffect(() => {
    reportSummary({ issues: summary.issues, tone: summary.tone })
  }, [reportSummary, summary.issues, summary.tone])

  if (alerts.length === 0) return null
  return (
    <div id={overviewAlertsId}>
      <OverviewAlertsList alerts={alerts} />
    </div>
  )
}

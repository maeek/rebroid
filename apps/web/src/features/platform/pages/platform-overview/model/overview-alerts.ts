import { formatBytes } from '@/lib/format-bytes'
import { aiBillingIssueLabel } from '@/shared/model/ai/ai-billing-issue'
import {
  activeBackupJob,
  backupJobProgress,
  backupJobProgressText,
  recentBackupOutcome
} from '@/shared/model/backups/backup-presentation'
import { dockerRuntimeHealth, type DisplayServiceHealth } from '@/shared/model/diagnostics/service-health'
import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import type { Locale } from '@/i18n/locales'
import type { OverviewAlertInputs } from '@/shared/contracts/overview-alerts'
import type { useTranslations } from 'next-intl'

/** The alert messages and the language their numbers are written in. */
export type OverviewAlertText = {
  t: ReturnType<typeof useTranslations<'platformPages.overview.alerts'>>
  locale: Locale
}

export type OverviewAlertTone = 'danger' | 'warning' | 'info'

export type OverviewAlert = {
  id: string
  tone: OverviewAlertTone
  title: string
  detail?: string
  href: string
  /** 0 to 100 for work in progress with a known size. */
  progress?: number | null
}

// The same limits the System health page marks.
const cpuWarningPercent = 90
const memoryWarningPercent = 90
const storageWarningBytes = 10 * 1024 ** 3
const storageDangerBytes = 2 * 1024 ** 3

const systemHealthHref = '/platform/services'

const services = [
  { key: 'display', href: '/platform/casting' },
  { key: 'firewall', href: '/security/firewall' },
  { key: 'ocr', href: '/platform/ocr' },
  { key: 'docker', href: '/runtime/docker' }
] as const

const serviceAlert = (
  service: (typeof services)[number],
  health: DisplayServiceHealth | undefined,
  { t }: OverviewAlertText
): OverviewAlert | null => {
  if (!health || health.ok || health.status === 'disabled' || health.status === 'healthy') return null
  const offline = health.status === 'offline'
  return {
    id: `service:${service.key}`,
    tone: offline ? 'danger' : 'warning',
    title: t(offline ? 'service.offline' : 'service.unhealthy', { service: t(`service.names.${service.key}`) }),
    detail: health.message.trim() || undefined,
    href: service.href
  }
}

const serviceAlerts = (health: OverviewAlertInputs['health'], text: OverviewAlertText) => {
  if (!health) return []
  const byKey = {
    display: health.display,
    firewall: health.firewall,
    ocr: health.ocr,
    docker: dockerRuntimeHealth({ services: health })
  }
  return services.map(service => serviceAlert(service, byKey[service.key], text))
}

const hostAlerts = (
  { host, dockerFreeBytes }: OverviewAlertInputs,
  { t, locale }: OverviewAlertText
): (OverviewAlert | null)[] => {
  const percent = (value: number) => Math.round(value)
  const bytes = (value: number) => formatBytes(value, { precision: 'compact', locale })
  const memoryPercent = host?.memoryTotalBytes ? (host.memoryUsedBytes / host.memoryTotalBytes) * 100 : null
  return [
    host?.cpuPercent != null && host.cpuPercent >= cpuWarningPercent
      ? {
          id: 'host:cpu',
          tone: 'warning',
          title: t('host.cpu.title', { percent: percent(host.cpuPercent) }),
          detail: t('host.cpu.detail'),
          href: systemHealthHref
        }
      : null,
    host && memoryPercent !== null && memoryPercent >= memoryWarningPercent
      ? {
          id: 'host:memory',
          tone: 'warning',
          title: t('host.memory.title', { percent: percent(memoryPercent) }),
          detail: t('host.memory.detail', { used: bytes(host.memoryUsedBytes), total: bytes(host.memoryTotalBytes) }),
          href: systemHealthHref
        }
      : null,
    dockerFreeBytes !== null && dockerFreeBytes < storageWarningBytes
      ? {
          id: 'host:storage',
          tone: dockerFreeBytes < storageDangerBytes ? 'danger' : 'warning',
          title: t('host.storage.title'),
          detail: t('host.storage.detail', { free: bytes(dockerFreeBytes) }),
          href: systemHealthHref
        }
      : null
  ]
}

const backupAlerts = (
  jobs: OverviewAlertInputs['backupJobs'],
  now: number,
  { t }: OverviewAlertText
): (OverviewAlert | null)[] => {
  if (!jobs) return []
  const active = activeBackupJob(jobs)
  if (active)
    return [
      {
        id: `backup:${active.id}`,
        tone: 'info',
        title: active.status === 'queued' ? t('backup.queued') : t('backup.running'),
        detail: backupJobProgressText(active, now),
        href: '/platform/backups',
        progress: backupJobProgress(active)
      }
    ]
  const outcome = recentBackupOutcome(jobs, now)
  if (outcome?.status === 'failed')
    return [
      {
        id: `backup:${outcome.id}`,
        tone: 'danger',
        title: t('backup.failed'),
        detail: outcome.error?.trim() || undefined,
        href: '/platform/backups'
      }
    ]
  const notRestarted = outcome?.devicesNotRestarted?.length ?? 0
  if (outcome && notRestarted > 0)
    return [
      {
        id: `backup:${outcome.id}:not-restarted`,
        tone: 'warning',
        title: t('backup.notRestarted.title', { count: notRestarted }),
        detail: t('backup.notRestarted.detail'),
        href: '/platform/backups'
      }
    ]
  return []
}

const aiAlerts = (issues: OverviewAlertInputs['aiBillingIssues'], { t }: OverviewAlertText): OverviewAlert[] =>
  (issues ?? []).map(({ providerId, issue }) => ({
    id: `ai:${providerId}`,
    tone: 'warning',
    title: aiBillingIssueLabel(issue.code),
    detail: t('ai.detail'),
    href: `/platform/ai/${encodeURIComponent(providerId)}`
  }))

const gatewayAlerts = (gateways: OverviewAlertInputs['egressGateways']): OverviewAlert[] =>
  (gateways ?? []).flatMap(gateway => {
    const state = egressGatewayStatePresentation(gateway.state)
    // Reconnecting settles by itself; it only matters when it does not.
    if (state.routesTraffic || gateway.state === 'reconnecting') return []
    return [
      {
        id: `egress:${gateway.id}`,
        tone: state.tone === 'danger' ? 'danger' : 'warning',
        title: `${gateway.name}: ${state.label.toLowerCase()}`,
        detail: state.description,
        href: '/security/egress-gateways'
      } satisfies OverviewAlert
    ]
  })

const toneOrder: Record<OverviewAlertTone, number> = { danger: 0, warning: 1, info: 2 }

/** What an administrator should know right away, most urgent first. */
export const buildOverviewAlerts = (
  inputs: OverviewAlertInputs,
  now: number,
  text: OverviewAlertText
): OverviewAlert[] =>
  [
    ...serviceAlerts(inputs.health, text),
    ...hostAlerts(inputs, text),
    ...backupAlerts(inputs.backupJobs, now, text),
    ...gatewayAlerts(inputs.egressGateways),
    ...aiAlerts(inputs.aiBillingIssues, text)
  ]
    .filter((alert): alert is OverviewAlert => alert !== null)
    .sort((left, right) => toneOrder[left.tone] - toneOrder[right.tone])

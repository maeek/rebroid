import { formatBytes } from '@/lib/format-bytes'
import { activeBackupJob, backupJobProgress, recentBackupOutcome } from '@/shared/model/backups/backup-presentation'
import { dockerRuntimeHealth, type DisplayServiceHealth } from '@/shared/model/diagnostics/service-health'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { pagePath } from '@/shared/navigation/path'
import { hostDiskHealth } from '../../../services/host-disk-health'
import { egressStatePresentation } from '../../egress-gateways/egress-gateway-text'
import type { EgressGatewayTranslator } from '../../egress-gateways/egress-gateway-translator'
import type { Locale } from '@/i18n/locales'
import type { Alert } from '@/shared/contracts/alerts'
import type { BackupJob } from '@/shared/contracts/backups'
import type { OverviewAlertInputs } from '@/shared/contracts/overview-alerts'
import type { AlertText } from '@/shared/model/alerts/alert-text'
import type { Route } from 'next'
import type { useTranslations } from 'next-intl'

/** The alert messages and the language their numbers are written in. */
export type OverviewAlertText = {
  t: ReturnType<typeof useTranslations<'platformPages.overview.alerts'>>
  /** The egress gateway page's messages, for gateway states. */
  egress: EgressGatewayTranslator
  locale: Locale
  /** Words what the alert rules found. */
  alertText: (alert: Alert) => AlertText
  /** The running backup's progress line, from the backup presentation hook. */
  backupProgress: (job: BackupJob, now: number) => string
}

export type OverviewAlertTone = 'danger' | 'warning' | 'info'

export type OverviewAlert = {
  id: string
  tone: OverviewAlertTone
  title: string
  detail?: string
  href: Route
  /** 0 to 100 for work in progress with a known size. */
  progress?: number | null
}

const storageWarningBytes = 10 * 1024 ** 3
const storageDangerBytes = 2 * 1024 ** 3

/** The rest is on the alerts page. */
const maxMachineAlerts = 5

const alertsHref = pagePath('/admin/system/alerts')
const systemHealthHref = pagePath('/admin/system/health')

const services = [
  { key: 'display', href: pagePath('/admin/android/display') },
  { key: 'firewall', href: pagePath('/admin/networking/firewall') },
  { key: 'ocr', href: pagePath('/admin/integrations/ocr') },
  { key: 'docker', href: pagePath('/admin/docker') }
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

/** Health does not check an engine the deployment does not have, but Docker being on says that one is expected. */
const engineAlerts = (missing: boolean, { t }: OverviewAlertText): OverviewAlert[] =>
  missing
    ? [
        {
          id: 'engine:missing',
          tone: 'danger',
          title: t('engineMissing.title'),
          detail: t('engineMissing.detail'),
          href: systemHealthHref
        }
      ]
    : []

/** The server's disk against the minimum of the orchestrator, or Docker's free space where that is all there is. */
const storageAlert = (
  { health, dockerFreeBytes }: OverviewAlertInputs,
  { t, locale }: OverviewAlertText
): OverviewAlert | null => {
  const bytes = (value: number) => formatBytes(value, { precision: 'compact', locale })
  const disk = hostDiskHealth(health)
  if (disk) {
    const { level, freeBytes, minimumBytes } = disk
    if (level === 'ok') return null
    return {
      id: 'host:storage',
      tone: level === 'short' ? 'danger' : 'warning',
      title: t(`host.disk.${level}.title`),
      detail: t(`host.disk.${level}.detail`, { free: bytes(freeBytes), minimum: bytes(minimumBytes) }),
      href: systemHealthHref
    }
  }
  if (dockerFreeBytes === null || dockerFreeBytes >= storageWarningBytes) return null
  return {
    id: 'host:storage',
    tone: dockerFreeBytes < storageDangerBytes ? 'danger' : 'warning',
    title: t('host.storage.title'),
    detail: t('host.storage.detail', { free: bytes(dockerFreeBytes) }),
    href: systemHealthHref
  }
}

/** What the alert rules found. The server's own disks are left to the storage alert while that one shows. */
const machineAlerts = (
  { openAlerts }: OverviewAlertInputs,
  storageShown: boolean,
  { t, alertText }: OverviewAlertText
): OverviewAlert[] => {
  const shown = (openAlerts ?? []).filter(
    ({ kind, hostId }) => !(storageShown && kind === 'host.disk' && isLocalDockerHost(hostId))
  )
  const alerts = shown.slice(0, maxMachineAlerts).map((alert): OverviewAlert => {
    const { title, detail, tone, href } = alertText(alert)
    return { id: `alert:${alert.id}`, tone, title, detail, href: href ?? alertsHref }
  })
  const more = shown.length - alerts.length
  if (more === 0) return alerts
  return [...alerts, { id: 'alert:more', tone: 'warning', title: t('more', { count: more }), href: alertsHref }]
}

const hostAlerts = (inputs: OverviewAlertInputs, text: OverviewAlertText) => {
  const storage = storageAlert(inputs, text)
  return [storage, ...machineAlerts(inputs, storage !== null, text)]
}

const backupAlerts = (
  jobs: OverviewAlertInputs['backupJobs'],
  now: number,
  { t, backupProgress }: OverviewAlertText
): (OverviewAlert | null)[] => {
  if (!jobs) return []
  const active = activeBackupJob(jobs)
  if (active)
    return [
      {
        id: `backup:${active.id}`,
        tone: 'info',
        title: active.status === 'queued' ? t('backup.queued') : t('backup.running'),
        detail: backupProgress(active, now),
        href: pagePath('/admin/system/backups'),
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
        href: pagePath('/admin/system/backups')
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
        href: pagePath('/admin/system/backups')
      }
    ]
  return []
}

const aiAlerts = (issues: OverviewAlertInputs['aiBillingIssues'], { t }: OverviewAlertText): OverviewAlert[] =>
  (issues ?? []).map(({ providerId, issue }) => ({
    id: `ai:${providerId}`,
    tone: 'warning',
    title: t(`ai.issue.${issue.code}`),
    detail: t('ai.detail'),
    href: pagePath('/admin/integrations/ai-providers/[providerId]', { providerId })
  }))

const gatewayAlerts = (
  gateways: OverviewAlertInputs['egressGateways'],
  { t, egress }: OverviewAlertText
): OverviewAlert[] =>
  (gateways ?? []).flatMap(gateway => {
    const state = egressStatePresentation(egress, gateway.state)
    // Reconnecting settles by itself; it only matters when it does not.
    if (state.routesTraffic || gateway.state === 'reconnecting') return []
    return [
      {
        id: `egress:${gateway.id}`,
        tone: state.tone === 'danger' ? 'danger' : 'warning',
        title: t('gateway.title', { name: gateway.name, state: state.label }),
        detail: state.description,
        href: pagePath('/admin/networking/egress-gateways')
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
    ...engineAlerts(inputs.engineMissing, text),
    ...serviceAlerts(inputs.health, text),
    ...hostAlerts(inputs, text),
    ...backupAlerts(inputs.backupJobs, now, text),
    ...gatewayAlerts(inputs.egressGateways, text),
    ...aiAlerts(inputs.aiBillingIssues, text)
  ]
    .filter((alert): alert is OverviewAlert => alert !== null)
    .sort((left, right) => toneOrder[left.tone] - toneOrder[right.tone])

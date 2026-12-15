import { formatBytes } from '@/lib/format-bytes'
import { countLabel } from '@/lib/plural'
import { activeBackupJob, backupJobProgress, recentBackupOutcome } from '@/shared/model/backups/backup-presentation'
import { dockerRuntimeHealth, type DisplayServiceHealth } from '@/shared/model/diagnostics/service-health'
import { egressGatewayStatePresentation } from '@/shared/model/network/egress-gateway-state'
import type { OpenAiBillingIssue } from '@/shared/contracts/ai-provider'
import type { BackupJob } from '@/shared/contracts/backups'
import type { OverviewAlertInputs } from '@/shared/contracts/overview-alerts'

export type OverviewAlertTone = 'danger' | 'warning' | 'info'

/** The translated labels the alerts need, supplied by the page so this model stays language-neutral. */
export type OverviewAlertLabels = {
  billingIssue: (code: OpenAiBillingIssue['code']) => string
  backupProgress: (job: BackupJob, now: number) => string
}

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
  { key: 'display', name: 'Display service', href: '/platform/casting' },
  { key: 'firewall', name: 'Firewall agent', href: '/security/firewall' },
  { key: 'ocr', name: 'OCR service', href: '/platform/ocr' },
  { key: 'docker', name: 'Docker', href: '/runtime/docker' }
] as const

const serviceAlert = (
  service: (typeof services)[number],
  health: DisplayServiceHealth | undefined
): OverviewAlert | null => {
  if (!health || health.ok || health.status === 'disabled' || health.status === 'healthy') return null
  const offline = health.status === 'offline'
  return {
    id: `service:${service.key}`,
    tone: offline ? 'danger' : 'warning',
    title: `${service.name} ${offline ? 'offline' : 'unhealthy'}`,
    detail: health.message.trim() || undefined,
    href: service.href
  }
}

const serviceAlerts = (health: OverviewAlertInputs['health']) => {
  if (!health) return []
  const byKey = {
    display: health.display,
    firewall: health.firewall,
    ocr: health.ocr,
    docker: dockerRuntimeHealth({ services: health })
  }
  return services.map(service => serviceAlert(service, byKey[service.key]))
}

const percent = (value: number) => `${Math.round(value)}%`
const bytes = (value: number) => formatBytes(value, { precision: 'compact' })

const hostAlerts = ({ host, dockerFreeBytes }: OverviewAlertInputs): (OverviewAlert | null)[] => {
  const memoryPercent = host?.memoryTotalBytes ? (host.memoryUsedBytes / host.memoryTotalBytes) * 100 : null
  return [
    host?.cpuPercent != null && host.cpuPercent >= cpuWarningPercent
      ? {
          id: 'host:cpu',
          tone: 'warning',
          title: `Host CPU at ${percent(host.cpuPercent)}`,
          detail: 'Averaged over the last 10 seconds. Devices may respond slowly.',
          href: systemHealthHref
        }
      : null,
    host && memoryPercent !== null && memoryPercent >= memoryWarningPercent
      ? {
          id: 'host:memory',
          tone: 'warning',
          title: `Host memory at ${percent(memoryPercent)}`,
          detail: `${bytes(host.memoryUsedBytes)} of ${bytes(host.memoryTotalBytes)} in use. Devices may not start.`,
          href: systemHealthHref
        }
      : null,
    dockerFreeBytes !== null && dockerFreeBytes < storageWarningBytes
      ? {
          id: 'host:storage',
          tone: dockerFreeBytes < storageDangerBytes ? 'danger' : 'warning',
          title: 'Docker storage is low',
          detail: `${bytes(dockerFreeBytes)} free. Devices, image pulls and backups fail when it runs out.`,
          href: systemHealthHref
        }
      : null
  ]
}

const backupAlerts = (
  jobs: OverviewAlertInputs['backupJobs'],
  now: number,
  labels: OverviewAlertLabels
): (OverviewAlert | null)[] => {
  if (!jobs) return []
  const active = activeBackupJob(jobs)
  if (active)
    return [
      {
        id: `backup:${active.id}`,
        tone: 'info',
        title: active.status === 'queued' ? 'Backup queued' : 'Backup in progress',
        detail: labels.backupProgress(active, now),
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
        title: 'Last backup failed',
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
        title: `${countLabel(notRestarted, 'device was', 'devices were')} not started again after the backup`,
        detail: 'Start them from their device pages.',
        href: '/platform/backups'
      }
    ]
  return []
}

const aiAlerts = (issues: OverviewAlertInputs['aiBillingIssues'], labels: OverviewAlertLabels): OverviewAlert[] =>
  (issues ?? []).map(({ providerId, issue }) => ({
    id: `ai:${providerId}`,
    tone: 'warning',
    title: labels.billingIssue(issue.code),
    detail: 'AI steps and agents that use this provider fail until it is resolved.',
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
  labels: OverviewAlertLabels
): OverviewAlert[] =>
  [
    ...serviceAlerts(inputs.health),
    ...hostAlerts(inputs),
    ...backupAlerts(inputs.backupJobs, now, labels),
    ...gatewayAlerts(inputs.egressGateways),
    ...aiAlerts(inputs.aiBillingIssues, labels)
  ]
    .filter((alert): alert is OverviewAlert => alert !== null)
    .sort((left, right) => toneOrder[left.tone] - toneOrder[right.tone])

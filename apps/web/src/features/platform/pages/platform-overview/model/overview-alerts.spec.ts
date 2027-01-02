import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { alertText } from '@/shared/model/alerts/alert-text'
import { pagePath } from '@/shared/navigation/path'
import { buildOverviewAlerts as buildAlerts } from './overview-alerts'
import type { Locale } from '@/i18n/locales'
import type { Alert } from '@/shared/contracts/alerts'
import type { BackupJob } from '@/shared/contracts/backups'
import type { OverviewAlertInputs } from '@/shared/contracts/overview-alerts'

const text = (locale: Locale) => ({
  locale,
  t: createTranslator({ locale, messages: loadMessages(locale), namespace: 'platformPages.overview.alerts' }),
  egress: createTranslator({ locale, messages: loadMessages(locale), namespace: 'platformEgressGateways' }),
  alertText: (alert: Alert) =>
    alertText(alert, createTranslator({ locale, messages: loadMessages(locale), namespace: 'alerts' }), hostId =>
      hostId ? pagePath('/admin/hosts/[hostId]', { hostId }) : null
    ),
  backupProgress: () => 'Copying device data'
})
const buildOverviewAlerts = (value: OverviewAlertInputs, at: number) => buildAlerts(value, at, text('en'))

const now = Date.parse('2026-12-15T12:00:00Z')
const gib = 1024 ** 3
const healthy = { ok: true, status: 'healthy', message: 'Service is responding.' } as const

const inputs = (overrides: Partial<OverviewAlertInputs> = {}): OverviewAlertInputs => ({
  collectedAt: new Date(now).toISOString(),
  openAlerts: [],
  dockerFreeBytes: 200 * gib,
  health: {
    orchestrator: healthy,
    docker: healthy,
    runtime: healthy,
    display: healthy,
    firewall: { ok: false, status: 'disabled', message: 'Firewall is turned off.' },
    ocr: healthy
  },
  engineMissing: false,
  backupJobs: [],
  aiBillingIssues: [],
  egressGateways: [],
  ...overrides
})

const job = (overrides: Partial<BackupJob>): BackupJob =>
  ({
    id: 'job-1',
    status: 'completed',
    phase: 'done',
    bytesWritten: 0,
    estimatedBytes: null,
    fileName: null,
    error: null,
    devicesNotRestarted: [],
    createdAt: '2026-12-15T10:00:00Z',
    startedAt: '2026-12-15T10:00:00Z',
    completedAt: '2026-12-15T10:05:00Z',
    ownerLabel: 'Admin',
    ...overrides
  }) as BackupJob

const hostAlert = (overrides: Partial<Alert> = {}): Alert => ({
  id: 'cpu',
  kind: 'host.cpu',
  hostId: 'local',
  hostName: null,
  target: null,
  targetId: null,
  reason: null,
  value: 93.4,
  limit: 90,
  minutes: 10,
  startedAt: '2026-12-15T11:00:00Z',
  endedAt: null,
  ...overrides
})

const titles = (value: OverviewAlertInputs) => buildOverviewAlerts(value, now).map(alert => alert.title)

describe('overview alerts', () => {
  it('shows a full disk of the server once, and those of other hosts beside it', () => {
    const disk = { kind: 'host.disk', target: '/dev/sda1', value: 97, minutes: null } as const
    const openAlerts = [
      hostAlert({ ...disk, id: 'own' }),
      hostAlert({ ...disk, id: 'nas', hostId: 'nas-id', hostName: 'nas' })
    ]
    expect(titles(inputs({ openAlerts, dockerFreeBytes: gib }))).toEqual([
      'Docker storage is low',
      'Disk /dev/sda1 97% full'
    ])
    expect(titles(inputs({ openAlerts }))).toHaveLength(2)
  })

  it('measures the server disk against its minimum, and leaves Docker storage to where that is not known', () => {
    const withDisk = (level: string, freeGib: number, dockerFreeBytes: number | null = null) =>
      inputs({
        dockerFreeBytes,
        health: {
          ...inputs().health!,
          'host-disk': {
            'host-disk': {
              ok: level === 'ok',
              status: level === 'ok' ? 'healthy' : 'unhealthy',
              message: 'Disk.',
              details: { level, freeBytes: freeGib * gib, minimumBytes: 10 * gib }
            }
          }
        }
      })
    expect(buildOverviewAlerts(withDisk('ok', 200, gib), now)).toEqual([])
    expect(buildOverviewAlerts(withDisk('low', 15), now)).toMatchObject([
      { tone: 'warning', title: 'Server disk space is low', detail: '15 GB free. The minimum is 10 GB.' }
    ])
    expect(buildOverviewAlerts(withDisk('short', 3.5, gib), now)).toMatchObject([
      {
        tone: 'danger',
        title: 'Server disk space is below the minimum',
        detail:
          '3.5 GB free. The minimum is 10 GB. New devices, containers, images, APK uploads and backups are refused.',
        href: '/admin/system/health'
      }
    ])
  })

  it('names offline and unhealthy services, worst first', () => {
    const alerts = buildOverviewAlerts(
      inputs({
        health: {
          ...inputs().health!,
          ocr: { ok: false, status: 'unhealthy', message: 'Model is loading.' },
          display: { ok: false, status: 'offline', message: 'connect ECONNREFUSED' }
        }
      }),
      now
    )
    expect(alerts.map(({ title, detail, href }) => [title, detail, href])).toEqual([
      ['Display service offline', 'connect ECONNREFUSED', '/admin/android/display'],
      ['OCR service unhealthy', 'Model is loading.', '/admin/integrations/ocr']
    ])
  })

  it('shows a running backup with its progress, and a failed one until a day has passed', () => {
    const [running] = buildOverviewAlerts(
      inputs({
        backupJobs: [
          job({
            id: 'b',
            status: 'running',
            phase: 'volumes',
            bytesWritten: 25,
            estimatedBytes: 100,
            completedAt: null
          })
        ]
      }),
      now
    )
    expect(running).toMatchObject({ tone: 'info', title: 'Backup in progress', progress: 25 })

    const failed = job({ status: 'failed', error: 'Disk full.' })
    expect(buildOverviewAlerts(inputs({ backupJobs: [failed] }), now)).toMatchObject([
      { tone: 'danger', title: 'Last backup failed', detail: 'Disk full.', href: '/admin/system/backups' }
    ])
    expect(titles(inputs({ backupJobs: [failed] }))).toHaveLength(1)
    expect(buildOverviewAlerts(inputs({ backupJobs: [failed] }), now + 2 * 24 * 60 * 60_000)).toEqual([])
    expect(titles(inputs({ backupJobs: [job({})] }))).toEqual([])
  })

  it('reports egress gateways without traffic and AI billing problems, but not a reconnecting gateway', () => {
    expect(
      titles(
        inputs({
          egressGateways: [
            { id: 'g1', name: 'Sweden VPN', state: 'tunnel-down' },
            { id: 'g2', name: 'Home', state: 'reconnecting' },
            { id: 'g3', name: 'Work', state: 'connected' }
          ],
          aiBillingIssues: [
            { providerId: 'openai', issue: { code: 'insufficient_quota', observedAt: '2026-12-15T11:00:00Z' } }
          ]
        })
      )
    ).toEqual(['Sweden VPN: Tunnel down', 'OpenAI quota exceeded'])
  })
})

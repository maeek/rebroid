import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { alertText } from '@/shared/model/alerts/alert-text'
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
    alertText(alert, createTranslator({ locale, messages: loadMessages(locale), namespace: 'alerts' })),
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
    skippedDevices: [],
    stoppedDeviceIds: [],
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
  it('stays empty while everything is healthy, including services that are turned off', () => {
    expect(buildOverviewAlerts(inputs(), now)).toEqual([])
  })

  it('does not warn about Docker while Android is off and the runtime is not checked', () => {
    const off = { ok: false, status: 'disabled', message: 'Not checked while Android is off.' } as const
    expect(titles(inputs({ health: { ...inputs().health!, runtime: off, display: off } }))).toEqual([])
  })

  it('names a missing container engine while Docker is on, although health does not check it', () => {
    const unchecked = { ok: false, status: 'disabled', message: 'Not checked.' } as const
    const health = { ...inputs().health!, docker: unchecked, runtime: unchecked, display: unchecked }
    expect(buildOverviewAlerts(inputs({ health, engineMissing: true }), now)).toMatchObject([
      { tone: 'danger', title: 'No container engine', href: '/admin/system/health' }
    ])
    expect(titles(inputs({ health }))).toEqual([])
  })

  it('shows what the alert rules found, each with the page to look at', () => {
    const openAlerts = [
      hostAlert(),
      hostAlert({ id: 'away', kind: 'host.away', hostId: 'nas-id', hostName: 'nas', value: null, limit: null }),
      hostAlert({
        id: 'db',
        kind: 'container.failed',
        reason: 'exited',
        target: 'db',
        targetId: 'c1',
        value: 1,
        limit: null,
        minutes: null
      })
    ]
    expect(buildOverviewAlerts(inputs({ openAlerts }), now)).toEqual([
      { id: 'alert:away', tone: 'danger', title: 'Agent not connected', detail: 'nas', href: '/admin/hosts/nas-id' },
      {
        id: 'alert:db',
        tone: 'danger',
        title: 'db stopped with exit code 1',
        detail: 'This host',
        href: '/admin/docker/containers/local/c1'
      },
      {
        id: 'alert:cpu',
        tone: 'warning',
        title: 'CPU at 93%',
        detail: 'This host, over 90% for 10 minutes',
        href: '/admin/system/health'
      }
    ])
    expect(buildOverviewAlerts(inputs({ openAlerts: null }), now)).toEqual([])
  })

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

  it('leaves the rest of many to the alerts page', () => {
    const openAlerts = Array.from({ length: 8 }, (_, index) => hostAlert({ id: String(index) }))
    const alerts = buildOverviewAlerts(inputs({ openAlerts }), now)
    expect(alerts).toHaveLength(6)
    expect(alerts.at(-1)).toMatchObject({ title: '3 more alerts', href: '/admin/system/alerts' })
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

  it('warns about devices a backup could not start again', () => {
    expect(
      titles(
        inputs({
          backupJobs: [job({ devicesNotRestarted: [{ applicationId: 'a', name: 'Pixel', reason: 'limit' }] as never })]
        })
      )
    ).toEqual(['1 device was not started again after the backup'])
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

  it('skips sources that could not be read', () => {
    expect(
      buildOverviewAlerts(
        inputs({
          openAlerts: null,
          dockerFreeBytes: null,
          health: null,
          backupJobs: null,
          aiBillingIssues: null,
          egressGateways: null
        }),
        now
      )
    ).toEqual([])
  })
  it('writes the alerts in Polish with Polish plurals and numbers', () => {
    const alerts = buildAlerts(
      inputs({
        dockerFreeBytes: 1.5 * gib,
        backupJobs: [
          job({
            devicesNotRestarted: [
              { applicationId: 'a', name: 'Pixel', reason: 'limit' },
              { applicationId: 'b', name: 'Tablet', reason: 'limit' }
            ] as never
          })
        ]
      }),
      now,
      text('pl')
    )
    expect(alerts.map(({ title, detail }) => [title, detail])).toEqual([
      [
        'Mało miejsca na dane Dockera',
        'Wolne: 1,5 GB. Gdy zabraknie miejsca, urządzenia, pobieranie obrazów i kopie zapasowe przestaną działać.'
      ],
      ['2 urządzenia nie zostały ponownie uruchomione po kopii zapasowej', 'Uruchom je ze stron urządzeń.']
    ])
  })
})

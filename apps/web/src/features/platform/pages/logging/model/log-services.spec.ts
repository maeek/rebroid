import { describe, expect, it } from 'vitest'
import { filterLogEntries, logServicePresence, logServices, toLogEntryViews } from './log-services'
import type { ServiceLogs } from '@/shared/contracts/service-logs'

const logs: ServiceLogs = {
  collectedAt: '2026-12-15T12:00:00.000Z',
  sources: [
    { component: 'rebroid', containerId: 'app', containerName: 'deploy-rebroid-1', state: 'running', available: true },
    {
      component: 'external-adb',
      containerId: 'adb',
      containerName: 'deploy-external-adb-1',
      state: 'exited',
      available: true
    }
  ],
  entries: [
    {
      containerId: 'app',
      stream: 'stdout',
      timestamp: '2026-12-15T11:59:58.000Z',
      text: '{"level":30,"time":1797336000000,"service":"web","msg":"session.created","userId":"u1"}'
    },
    {
      containerId: 'adb',
      stream: 'stderr',
      timestamp: '2026-12-15T11:59:59.000Z',
      text: '{"level":50,"service":"display-sidecar","msg":"pairing failed","err":{"type":"Error"}}'
    },
    { containerId: 'app', stream: 'stderr', timestamp: '2026-12-15T11:59:59.500Z', text: 'node: warning text' }
  ]
}

describe('toLogEntryViews', () => {
  it('reads each line newest first and names the service that wrote it', () => {
    const [plain, broker, web] = toLogEntryViews(logs)
    expect(web).toMatchObject({
      service: 'web',
      severity: 'info',
      message: 'session.created',
      fields: { userId: 'u1' },
      time: new Date(1797336000000).toISOString(),
      structured: true
    })
    // The broker runs the display image, so its lines say display-sidecar; its container decides.
    expect(broker).toMatchObject({ service: 'external-adb', severity: 'error', stream: 'stderr' })
    expect(plain).toMatchObject({
      service: null,
      severity: null,
      message: 'node: warning text',
      time: '2026-12-15T11:59:59.500Z',
      structured: false
    })
  })

  it('gives repeated lines distinct ids', () => {
    const repeated = { ...logs, entries: [logs.entries[2], logs.entries[2]] }
    const [first, second] = toLogEntryViews(repeated)
    expect(first.id).not.toBe(second.id)
  })
})

describe('filterLogEntries', () => {
  const entries = toLogEntryViews(logs)

  it('narrows by service, minimum level and text', () => {
    expect(filterLogEntries(entries, { service: 'web', level: 'all', search: '' })).toHaveLength(1)
    expect(
      filterLogEntries(entries, { service: 'all', level: 'warn', search: '' }).map(entry => entry.service)
    ).toEqual(['external-adb'])
    expect(filterLogEntries(entries, { service: 'all', level: 'all', search: 'USERID' })).toHaveLength(1)
    expect(filterLogEntries(entries, { service: 'all', level: 'all', search: 'external-adb-1' })).toHaveLength(1)
  })
})

describe('logServicePresence', () => {
  const info = (service: string) => logServices.find(entry => entry.service === service)!

  it('reports running, stopped and missing services once logs are read', () => {
    expect(logServicePresence(info('edge'), logs.sources)).toBe('running')
    expect(logServicePresence(info('external-adb'), logs.sources)).toBe('stopped')
    expect(logServicePresence(info('ocr-sidecar'), logs.sources)).toBe('missing')
    expect(logServicePresence(info('ocr-sidecar'), undefined)).toBeUndefined()
  })
})

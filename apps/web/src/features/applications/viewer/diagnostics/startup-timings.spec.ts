import { describe, expect, it } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { readStartupTimings } from './startup-timings'

const app = { ...previewApp, containerId: 'current', provisioningStartedAt: new Date('2026-11-13T00:59:27.000Z') }
const output = [
  '2026-11-12T00:59:27.100Z Container created {"containerId":"old"}',
  '2026-11-13T00:59:27.328Z Lifecycle stage: container_creating {}',
  '2026-11-13T00:59:27.416Z Container created {"containerId":"current"}',
  '2026-11-13T00:59:27.423Z Lifecycle stage: container_starting {}',
  '2026-11-13T00:59:28.023Z Container start requested {"containerId":"current"}',
  '2026-11-13T00:59:50.000Z Android network attachment completed {"outcome":"retry_after_boot"}',
  '2026-11-13T00:59:51.000Z Android boot completed {}',
  '2026-11-13T00:59:55.679Z Android network attachment completed {"outcome":"connected","networkAttachmentMs":2500}',
  '2026-11-13T00:59:57.000Z Prepared Android remote access {"elapsedMs":1200}',
  '2026-11-13T00:59:57.010Z Lifecycle stage: ready {}'
].join('\n')
const at = (time: string) => Date.parse(`2026-11-13T${time}Z`)

describe('startup timings', () => {
  it('derives parallel boot and network phases from logged ends and measured durations', () => {
    const result = readStartupTimings(app, output, at('01:00:03.668'))
    expect(result.readyAt).toBe(at('00:59:57.010'))
    expect(result.phases).toEqual([
      { id: 'create', start: at('00:59:27.328'), end: at('00:59:27.416'), kind: 'step' },
      { id: 'start', start: at('00:59:27.423'), end: at('00:59:28.023'), kind: 'step' },
      { id: 'boot', start: at('00:59:28.023'), end: at('00:59:51.000'), kind: 'step' },
      { id: 'network', start: at('00:59:53.179'), end: at('00:59:55.679'), kind: 'step' },
      { id: 'adb', start: at('00:59:55.800'), end: at('00:59:57.000'), kind: 'step' },
      { id: 'finish', start: at('00:59:57.000'), end: at('00:59:57.010'), kind: 'step' },
      {
        id: 'first-frame',
        start: at('00:59:57.010'),
        end: at('01:00:03.668'),
        kind: 'wait'
      }
    ])
  })
  it('separates the wait before the viewer opened from viewer setup', () => {
    const frameAt = at('01:05:00.000')
    const result = readStartupTimings(app, output, frameAt, { requestToConnectMs: 900, connectToFrameMs: 2_100 })
    expect(result.phases.slice(-3)).toEqual([
      {
        id: 'viewer-wait',
        start: at('00:59:57.010'),
        end: frameAt - 3_000,
        kind: 'wait'
      },
      { id: 'viewer-session', start: frameAt - 3_000, end: frameAt - 2_100, kind: 'step' },
      { id: 'viewer-stream', start: frameAt - 2_100, end: frameAt, kind: 'step' }
    ])
  })
})

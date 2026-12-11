import { expect, it } from 'vitest'
import { createViewerStreamMetrics } from './viewer-stream-metrics'
import type { ViewerStreamMetricsV4 } from '@rebroid/android-application-core/viewer-stream'

const metrics = (collectedAt: number): ViewerStreamMetricsV4 => ({
  version: 4,
  transport: 'websocket',
  renderer: 'chromium-webcodecs',
  presentedFps: 30,
  effectiveProfile: {
    transport: 'websocket',
    codec: 'h264',
    maxSize: 0,
    maxFps: 60,
    bitrate: 8_000_000,
    iFrameInterval: 1,
    audio: false
  },
  collectedAt
})

it('keeps graph history per surface session and drops it on a new session or clear', () => {
  const store = createViewerStreamMetrics()
  store.record('main', { sessionId: 'a', runtimeId: 'runtime', metrics: metrics(1_000) })
  store.record('main', { sessionId: 'a', runtimeId: 'runtime', metrics: metrics(2_000) })
  expect(store.history('main', 'a', 'runtime')?.size).toBe(2)
  expect(store.history('main', 'b', 'runtime')).toBeUndefined()

  store.record('main', { sessionId: 'b', runtimeId: 'runtime', metrics: metrics(3_000) })
  expect(store.history('main', 'a', 'runtime')).toBeUndefined()
  expect(store.history('main', 'b', 'runtime')?.size).toBe(1)

  store.clear()
  expect(store.history('main', 'b', 'runtime')).toBeUndefined()
  expect(store.read('main')).toBeUndefined()
})

import {
  createStreamHistory,
  type StreamHistory,
  type StreamHistoryReader
} from '@/features/applications/viewer/tools/runtime-tools-panel/streaming/stream-history'
import type { ViewerStreamMetricsV4 } from '@rebroid/android-application-core/viewer-stream'

export type ViewerStreamSample = {
  sessionId: string
  runtimeId: string | null
  metrics: ViewerStreamMetricsV4
}

type SurfaceHistory = { sessionId: string; runtimeId: string | null; history: StreamHistory }

/** Latest sample and a bounded graph history per surface. Both live only as long as the viewer. */
export const createViewerStreamMetrics = () => {
  const samples = new Map<string, ViewerStreamSample>()
  const histories = new Map<string, SurfaceHistory>()
  const listeners = new Set<() => void>()

  return {
    read: (surfaceId: string) => samples.get(surfaceId),
    /** Graph history for the surface's current session, if it has reported any samples. */
    history: (surfaceId: string, sessionId: string, runtimeId: string | null): StreamHistoryReader | undefined => {
      const entry = histories.get(surfaceId)
      return entry?.sessionId === sessionId && entry.runtimeId === runtimeId ? entry.history.points : undefined
    },
    record: (surfaceId: string, sample: ViewerStreamSample) => {
      samples.set(surfaceId, sample)
      let entry = histories.get(surfaceId)
      if (entry?.sessionId !== sample.sessionId || entry.runtimeId !== sample.runtimeId) {
        entry = { sessionId: sample.sessionId, runtimeId: sample.runtimeId, history: createStreamHistory() }
        histories.set(surfaceId, entry)
      }
      entry.history.record(sample.metrics)
      listeners.forEach(listener => listener())
    },
    clear: () => {
      if (samples.size === 0 && histories.size === 0) return
      samples.clear()
      histories.clear()
      listeners.forEach(listener => listener())
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}

export type ViewerStreamMetrics = ReturnType<typeof createViewerStreamMetrics>

import { RingBuffer } from './ring-buffer'
import { createStreamHealthTracker, streamHistoryCapacity, type StreamHistoryPoint } from './stream-health'
import type { ViewerStreamMetricsV4 } from '@rebroid/android-application-core/viewer-stream'

export type StreamHistoryReader = Pick<RingBuffer<StreamHistoryPoint>, 'size' | 'at' | 'toArray'>

/** Browser-only graph history for one stream: a bounded ring of classified samples. */
export const createStreamHistory = (capacity = streamHistoryCapacity) => {
  const points = new RingBuffer<StreamHistoryPoint>(capacity)
  const track = createStreamHealthTracker()
  return {
    points: points as StreamHistoryReader,
    record: (metrics: ViewerStreamMetricsV4) => {
      const point = track(metrics)
      if (point) points.push(point)
    }
  }
}

export type StreamHistory = ReturnType<typeof createStreamHistory>

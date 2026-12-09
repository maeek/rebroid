export type ViewerStreamingPreset = 'low-latency' | 'balanced' | 'high-quality' | 'bandwidth-saver'

/** Encoder bitrate each streaming preset starts with, in Mbps. */
export const viewerStreamingPresetBitrates: Record<ViewerStreamingPreset, number> = {
  'low-latency': 16,
  balanced: 3,
  'high-quality': 16,
  'bandwidth-saver': 1.5
}

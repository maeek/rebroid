export const viewerStreamingPresets = ['low-latency', 'balanced', 'high-quality', 'bandwidth-saver'] as const

export type ViewerStreamingPreset = (typeof viewerStreamingPresets)[number]

export const isViewerStreamingPreset = (value: unknown): value is ViewerStreamingPreset =>
  viewerStreamingPresets.includes(value as ViewerStreamingPreset)

/** Encoder bitrate each streaming preset starts with, in Mbps. */
export const viewerStreamingPresetBitrates: Record<ViewerStreamingPreset, number> = {
  'low-latency': 16,
  balanced: 3,
  'high-quality': 16,
  'bandwidth-saver': 1.5
}

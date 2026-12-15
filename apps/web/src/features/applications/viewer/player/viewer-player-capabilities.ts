import { viewerPlayerDefinitions } from '@/features/applications/viewer/settings/viewer-settings'
import type { ViewerPlayer } from '@/features/applications/viewer/settings/viewer-settings'

/** `reason` names why the player is unavailable, as `viewer.streaming.playerUnavailable.<reason>`. */
type ViewerPlayerCapability = {
  supported: boolean
  reason: 'notReady' | 'unsupported' | null
}

type ViewerPlayerCapabilities = Record<ViewerPlayer, ViewerPlayerCapability>

export const getViewerPlayerCapabilities = (): ViewerPlayerCapabilities => {
  const unavailable: ViewerPlayerCapability = {
    supported: false,
    reason: 'notReady'
  }

  if (typeof window === 'undefined') {
    return Object.fromEntries(
      viewerPlayerDefinitions.map(player => [player.value, unavailable])
    ) as ViewerPlayerCapabilities
  }

  const hasWebRtc = typeof window.RTCPeerConnection !== 'undefined'
  const hasWorkerMedia =
    typeof window.Worker !== 'undefined' &&
    typeof window.OffscreenCanvas !== 'undefined' &&
    (typeof window.VideoDecoder !== 'undefined' || typeof window.MediaSource !== 'undefined')
  const supported = hasWebRtc || hasWorkerMedia

  return {
    webcodecs: {
      supported,
      reason: supported ? null : 'unsupported'
    }
  }
}

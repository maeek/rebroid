import {
  displaySessionSchema,
  scrcpySessionSchema,
  viewerActivitySchema,
  viewerControlResultSchema
} from '@rebroid/core/contracts/android-runtime'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest } from '../request'
import { applicationPath } from './application-path'
import type {
  ApplicationViewerControlCommand,
  ScrcpySessionAccess,
  ViewerStreamRequest
} from '@/shared/contracts/application'

export const orchestratorAppViewerClient = {
  sendViewerControl(id: string, command: ApplicationViewerControlCommand) {
    return jsonRequest(`${applicationPath(id)}/viewer/control`, 'POST', { command }, viewerControlResultSchema)
  },

  getScrcpySession(id: string, access: ScrcpySessionAccess = {}, prewarm?: ViewerStreamRequest) {
    const query = new URLSearchParams()
    if (access.control) query.set('control', 'true')
    if (access.clipboard) query.set('clipboard', 'true')
    if (access.screenshot) query.set('screenshot', 'true')
    if (prewarm) {
      query.set('bitrate', String(prewarm.bitrate))
      query.set('audio', String(prewarm.audio))
    }
    const suffix = query.size > 0 ? `?${query.toString()}` : ''
    return emptyRequest(`${applicationPath(id)}/viewer/session${suffix}`, scrcpySessionSchema)
  },

  recordViewerActivity(id: string, ownerUserId: string, runtimeKey: string) {
    return jsonRequest(
      `${applicationPath(id)}/viewer/activity`,
      'POST',
      { ownerUserId, runtimeKey },
      viewerActivitySchema
    )
  },

  createVirtualDisplay(id: string, access: ScrcpySessionAccess = {}) {
    const query = new URLSearchParams({
      control: String(access.control === true),
      clipboard: String(access.clipboard === true),
      screenshot: String(access.screenshot === true)
    })
    return emptyRequest(`${applicationPath(id)}/viewer/displays?${query}`, displaySessionSchema, {
      method: 'POST'
    })
  },

  releaseVirtualDisplay(id: string, surfaceId: string) {
    return emptyRequest(
      `${applicationPath(id)}/viewer/displays/${encodePathSegment(surfaceId)}/release`,
      displaySessionSchema,
      {
        method: 'POST'
      }
    )
  }
}

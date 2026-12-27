import 'server-only'
import { jsonRequestVoid } from '@/server/orchestrator/request'
import type { ViewerRevocationKind } from '@/server/persistence/web-maintenance-repository'
import type { RevokeWorkspaceStreams } from '@rebroid/core/contracts/container-workspace-streams'
import type { RevokeDisplaySessions } from '@rebroid/core/contracts/diagnostics'
import type { RevokeLiveEvents } from '@rebroid/core/contracts/live-events'
import type { RevokeRemoteDesktopSessions } from '@rebroid/core/contracts/remote-desktops'
import type { RevokeConsoleSessions } from '@rebroid/core/virtual-machines/console'

const maxOwnersPerRequest = 256

const revokePaths = {
  managed: '/platform/display-sidecar/sessions/revoke',
  external: '/devices/external/viewer-sessions/revoke',
  'vm-console': '/virtual-machines/console/sessions/revoke',
  'container-workspace': '/container-workspaces/streams/revoke',
  'remote-desktop': '/remote-desktops/sessions/revoke',
  events: '/events/revoke'
} satisfies Record<ViewerRevocationKind, string>

export const revokeViewerSessionsForUsers = async (
  userIds: readonly string[],
  signal?: AbortSignal,
  kind: ViewerRevocationKind = 'managed'
) => {
  const owners = [...new Set(userIds)]
  for (let start = 0; start < owners.length; start += maxOwnersPerRequest) {
    signal?.throwIfAborted()
    const input:
      | RevokeDisplaySessions
      | RevokeConsoleSessions
      | RevokeLiveEvents
      | RevokeWorkspaceStreams
      | RevokeRemoteDesktopSessions = {
      ownerUserIds: owners.slice(start, start + maxOwnersPerRequest)
    }
    await jsonRequestVoid(revokePaths[kind], 'POST', input, { signal })
  }
}

export const revokeUserViewerSessions = (userId: string) => revokeViewerSessionsForUsers([userId])

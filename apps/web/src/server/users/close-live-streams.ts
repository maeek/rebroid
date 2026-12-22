import 'server-only'
import { logger } from '@/server/observability/logger'
import { revokeViewerSessionsForUsers } from './revoke-viewer-sessions'

/**
 * Closes the live streams of an account that lost a session. Its tabs ask for a new token at once: the ended session
 * is refused and the others go on. A failure is only logged, since a stream without a renewal ends within a minute.
 */
export const closeLiveStreams = async (userId: string) => {
  try {
    await revokeViewerSessionsForUsers([userId], AbortSignal.timeout(5_000), 'events')
  } catch (error) {
    logger.warn('auth.sessions.live_streams_open', {
      errorName: error instanceof Error ? error.name : 'UnknownError'
    })
  }
}

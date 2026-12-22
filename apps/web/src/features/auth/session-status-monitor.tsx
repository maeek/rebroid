'use client'

import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { authPageHref, loginPath, requiredPasswordChangePath } from '@/shared/model/auth-return-path'
import { useStreamStatus } from '@/shared/model/live/live-events-provider'

export const SessionStatusMonitor = () => {
  const stream = useStreamStatus()
  useVisibilityAwareInterval({
    // A stream stops when it is refused, most likely because the session has ended.
    immediate: stream === 'stopped',
    // A live stream is renewed with the session, so it ends with it. That can take a minute, so a tab the user comes
    // back to still asks.
    intervalMs: stream === 'live' ? null : 15_000,
    task: async lifetime => {
      const signal = AbortSignal.any([lifetime, AbortSignal.timeout(5_000)])
      const response = await fetch('/api/auth/session-status', { cache: 'no-store', signal })
      if (response.status === 401 && !signal.aborted) {
        const { pathname, search, hash } = window.location
        const destination =
          pathname === requiredPasswordChangePath
            ? new URLSearchParams(search).get('returnTo')
            : pathname + search + hash
        window.location.replace(authPageHref(loginPath, destination))
      }
    }
  })
  return null
}

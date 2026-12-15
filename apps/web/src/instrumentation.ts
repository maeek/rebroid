import type { Instrumentation } from 'next'

// Keep each Node.js-only import inside an `if (process.env.NEXT_RUNTIME === 'nodejs')` block. Next.js compiles this
// file for the Edge runtime too, and only drops the import from that bundle when it sits in the branch itself; an
// early return leaves it in development builds, which then fail to bundle the SQLite driver.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (process.env.NEXT_PHASE === 'phase-production-build') return
    const { startWebMaintenance } = await import('@/server/maintenance/web-maintenance')
    startWebMaintenance()
    const { startLogLevelSync } = await import('@/server/observability/log-level-sync')
    startLogLevelSync()
    const { startInactiveAccountSweep } = await import('@/server/auth/account-inactivity')
    const { logger } = await import('@/server/observability/logger')
    startInactiveAccountSweep(error =>
      logger.error('accounts.inactive_sweep_failed', {
        errorName: error instanceof Error ? error.name : 'UnknownError'
      })
    )
  }
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { logger } = await import('@/server/observability/logger')
    const requestError = error instanceof Error ? error : new Error('Unknown request error')
    logger.error('next.request_error', {
      requestId: request.headers['x-request-id'],
      method: request.method,
      path: request.path,
      routePath: context.routePath,
      routeType: context.routeType,
      errorName: requestError.name,
      errorDigest: 'digest' in requestError ? requestError.digest : undefined
    })
  }
}

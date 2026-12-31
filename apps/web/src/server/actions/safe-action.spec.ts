import * as navigation from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import * as requestIds from '@/server/observability/request-id'
import { OrchestratorRequestError } from '@/server/orchestrator/request'

vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn()
}))
vi.mock('@/server/observability/request-id', () => ({
  getRequestId: vi.fn(() => Promise.resolve('request-1'))
}))

let consoleErrorSpy: MockInstance<typeof console.error>

beforeEach(() => {
  vi.mocked(requestIds.getRequestId).mockResolvedValue('request-1')
  vi.mocked(navigation.unstable_rethrow).mockImplementation((error: unknown) => {
    if (error instanceof Error && error.message === 'NEXT_REDIRECT') throw error
  })
  consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  consoleErrorSpy.mockRestore()
})

describe('safe server actions', () => {
  it('translates a refusal over disk space with its numbers', async () => {
    const { toActionError } = await import('./safe-action')
    const message = 'The server has 3.5 GB of free disk space, and new work needs at least 10 GB.'
    const refusal = new OrchestratorRequestError(message, 507, 'r', {
      code: 'host_disk_low',
      disk: { freeGb: 3.5, minimumGb: 10 }
    })
    expect(toActionError(refusal, 'r')).toMatchObject({
      message,
      messageKey: 'errors.limits.hostDisk',
      messageValues: { freeGb: 3.5, minimumGb: 10 }
    })
  })

  it('separates an unreachable orchestrator from one that answered with a service error', async () => {
    const { toActionError } = await import('./safe-action')
    const unreachable = new OrchestratorRequestError('Orchestrator request failed: fetch failed', 502, 'r', {
      transport: true
    })
    expect(toActionError(unreachable, 'r').message).toBe(
      'Could not reach the orchestrator. Check the runtime service and try again.'
    )

    const unavailable = new OrchestratorRequestError('Docker is down', 503, 'r', { code: 'unavailable' })
    expect(toActionError(unavailable, 'r')).toMatchObject({
      code: 'upstream_unavailable',
      message: 'A platform service is unavailable. Try again, or ask a platform administrator to check service health.'
    })
  })

  it('does not treat a rejected shared secret as an ended user session', async () => {
    const { toActionError } = await import('./safe-action')
    const failure = new OrchestratorRequestError('Unauthorized', 401, 'r', { code: 'unauthenticated' })
    expect(toActionError(failure, 'r').code).toBe('upstream_error')
  })

  it('redacts unexpected upstream server messages', async () => {
    const { runSafeAction } = await import('./safe-action')

    await expect(
      runSafeAction(
        () => {
          throw new OrchestratorRequestError('database connection string leaked', 500)
        },
        { fallbackMessage: 'Could not finish action.' }
      )
    ).resolves.toEqual({
      ok: false,
      requestId: 'request-1',
      error: {
        code: 'upstream_error',
        message: 'Could not finish action.',
        requestId: 'request-1',
        status: 500
      }
    })
  })
})

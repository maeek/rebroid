import * as navigation from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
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
  it('passes on the devices that block turning off egress routing', async () => {
    const { toActionError } = await import('./safe-action')
    const refusal = new OrchestratorRequestError('Set these devices to Direct first: Signal.', 409, 'r', {
      code: 'egress_gateways_in_use',
      devices: [{ id: 'app-1', name: 'Signal' }]
    })
    expect(toActionError(refusal, 'r')).toMatchObject({
      code: 'conflict',
      message: 'Set these devices to Direct first: Signal.',
      devices: [{ id: 'app-1', name: 'Signal' }]
    })
  })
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
  it('returns successful action data', async () => {
    const { runSafeAction } = await import('./safe-action')

    await expect(runSafeAction(() => 'saved')).resolves.toEqual({
      ok: true,
      data: 'saved',
      requestId: 'request-1'
    })
  })

  it('returns specific validation messages', async () => {
    const { runSafeAction } = await import('./safe-action')

    await expect(
      runSafeAction(() => {
        throw new PublicActionError('Current password is incorrect.', { code: 'validation', status: 422 })
      })
    ).resolves.toEqual({
      ok: false,
      requestId: 'request-1',
      error: {
        code: 'validation',
        message: 'Current password is incorrect.',
        requestId: 'request-1',
        status: 422
      }
    })
  })

  it('carries the message key of a web-authored failure so the client can translate it', async () => {
    const { runSafeAction } = await import('./safe-action')

    await expect(
      runSafeAction(() => {
        throw new PublicActionError('Password must be at least 12 characters.', {
          code: 'validation',
          status: 422,
          messageKey: 'errors.password.tooShort',
          messageValues: { minimum: 12 }
        })
      })
    ).resolves.toEqual({
      ok: false,
      requestId: 'request-1',
      error: {
        code: 'validation',
        message: 'Password must be at least 12 characters.',
        messageKey: 'errors.password.tooShort',
        messageValues: { minimum: 12 },
        requestId: 'request-1',
        status: 422
      }
    })
  })

  it('gives its own generic messages a message key and leaves orchestrator messages untranslated', async () => {
    const { toActionError } = await import('./safe-action')

    expect(toActionError(new Error('secret'), 'r')).toMatchObject({ messageKey: 'errors.action.failed' })
    expect(
      toActionError(new OrchestratorRequestError('fetch failed', 502, 'r', { transport: true }), 'r')
    ).toMatchObject({ messageKey: 'errors.action.orchestratorUnreachable' })

    const busy = new OrchestratorRequestError('Wait for the current start to finish.', 409, 'r', {
      code: 'application_busy'
    })
    expect(toActionError(busy, 'r')).not.toHaveProperty('messageKey')
    expect(toActionError(new Error('secret'), 'r', 'Could not start app.')).not.toHaveProperty('messageKey')
  })

  it('shows authored orchestrator messages by code and hides the rest', async () => {
    const { toActionError } = await import('./safe-action')
    const busy = new OrchestratorRequestError('Wait for the current start to finish, then try again.', 409, 'r', {
      code: 'application_busy',
      retryable: true
    })
    expect(toActionError(busy, 'r')).toMatchObject({
      code: 'conflict',
      message: 'Wait for the current start to finish, then try again.',
      retryable: true
    })

    const engine = new OrchestratorRequestError('connect ENOENT /var/run/docker.sock', 503, 'r', {
      code: 'container_engine_unavailable'
    })
    expect(toActionError(engine, 'r', 'Could not start app.').message).toMatch(/^The container engine is unavailable/)

    const generic = new OrchestratorRequestError('UNIQUE constraint failed: android_devices.name', 409, 'r', {
      code: 'conflict'
    })
    expect(toActionError(generic, 'r', 'Could not start app.').message).toBe('Could not start app.')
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

  it('preserves orchestrator request status without exposing its message', async () => {
    const { runSafeAction } = await import('./safe-action')

    await expect(
      runSafeAction(() => {
        throw new OrchestratorRequestError('Docker image is still used by a container.', 409)
      })
    ).resolves.toEqual({
      ok: false,
      requestId: 'request-1',
      error: {
        code: 'conflict',
        message: 'The action failed. Try again or check the server logs.',
        messageKey: 'errors.action.failed',
        requestId: 'request-1',
        status: 409
      }
    })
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

  it('falls back for production digest messages', async () => {
    const { runSafeAction } = await import('./safe-action')

    await expect(
      runSafeAction(
        () => {
          throw new Error(
            'An error occurred in the Server Components render. The specific message is omitted in production builds to avoid leaking sensitive details.'
          )
        },
        { fallbackMessage: 'Could not finish action.' }
      )
    ).resolves.toEqual({
      ok: false,
      requestId: 'request-1',
      error: { code: 'internal', message: 'Could not finish action.', requestId: 'request-1' }
    })
  })

  it('redacts unexpected server error messages', async () => {
    const { runSafeAction } = await import('./safe-action')

    await expect(
      runSafeAction(
        () => {
          throw new Error('database password is secret')
        },
        { fallbackMessage: 'Could not finish action.' }
      )
    ).resolves.toEqual({
      ok: false,
      requestId: 'request-1',
      error: { code: 'internal', message: 'Could not finish action.', requestId: 'request-1' }
    })
  })

  it('does not infer public visibility from familiar message wording', async () => {
    const { runSafeAction } = await import('./safe-action')

    await expect(
      runSafeAction(
        () => {
          throw new Error('Current password is incorrect.')
        },
        { fallbackMessage: 'Could not finish action.' }
      )
    ).resolves.toEqual({
      ok: false,
      requestId: 'request-1',
      error: { code: 'internal', message: 'Could not finish action.', requestId: 'request-1' }
    })
  })

  it('rethrows Next navigation errors', async () => {
    const { runSafeAction } = await import('./safe-action')

    await expect(
      runSafeAction(() => {
        throw new Error('NEXT_REDIRECT')
      })
    ).rejects.toThrow('NEXT_REDIRECT')
  })
})

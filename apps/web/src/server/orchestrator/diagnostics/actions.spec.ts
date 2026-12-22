import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getOrchestratorPageHealth } from '../orchestrator-page-read'
import { getOrchestratorHealthSummaryAction, releaseDisplaySidecarSessionsAction } from './actions'
import { orchestratorDiagnosticsClient } from './client'

const { getServerAuthSession, getUserById } = vi.hoisted(() => ({
  getServerAuthSession: vi.fn(),
  getUserById: vi.fn()
}))
vi.mock('@/server/auth/auth', () => ({ getServerAuthSession }))
vi.mock('@/server/auth/user', () => ({ userService: { getUserById } }))
vi.mock('@/server/persistence/account-sessions-repository', () => ({
  findActiveAccountSession: () => ({ lastActiveAt: 0, passwordChangeRequired: 0 })
}))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  redirect: (path: string) => {
    throw new Error(`Redirect to ${path}`)
  }
}))
vi.mock('./client', () => ({
  orchestratorDiagnosticsClient: {
    healthSummary: vi.fn(),
    releaseDisplaySidecarSession: vi.fn()
  }
}))

const account = { id: 'test-user', sessionVersion: 1, disabled: false, passwordChangeRequired: false }

describe('orchestrator diagnostics actions', () => {
  beforeEach(() => {
    getServerAuthSession.mockResolvedValue({
      user: {
        id: account.id,
        sessionId: 'test-session',
        sessionVersion: account.sessionVersion,
        authEpoch: 'test-epoch'
      }
    })
    getUserById.mockResolvedValue({ ...account, isPlatformAdmin: false })
  })

  it('uses the shallow health summary for routine status polling', async () => {
    getUserById.mockResolvedValue({ ...account, isPlatformAdmin: true })
    await getOrchestratorHealthSummaryAction()

    expect(orchestratorDiagnosticsClient.healthSummary).toHaveBeenCalledTimes(1)
  })

  it('ends several casting sessions, each at its own provider and with its own result', async () => {
    getUserById.mockResolvedValue({ ...account, isPlatformAdmin: true })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const release = vi
      .mocked(orchestratorDiagnosticsClient.releaseDisplaySidecarSession)
      .mockImplementation(id =>
        id === 'stuck'
          ? Promise.reject(new Error('refused'))
          : Promise.resolve({ id, applicationId: 'app', ownerUserId: 'owner' } as never)
      )
    await expect(
      releaseDisplaySidecarSessionsAction([
        { id: 'managed', external: false },
        { id: 'stuck', external: false },
        { id: 'phone', external: true }
      ])
    ).resolves.toMatchObject({
      ok: true,
      data: [
        { ok: true, data: { id: 'managed' } },
        { ok: false, error: { message: 'Could not end the casting session.' } },
        { ok: true, data: { id: 'phone' } }
      ]
    })
    expect(release.mock.calls).toEqual([['managed'], ['stuck'], ['phone', undefined, true]])
    expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event)).toEqual(
      ['managed', 'phone'].map(id =>
        expect.objectContaining({
          actorUserId: 'test-user',
          action: 'application.viewer.end_session',
          resourceType: 'casting_session',
          resourceId: id,
          details: { applicationId: 'app', ownerUserId: 'owner' }
        })
      )
    )
  })

  it('denies non-admin accounts before requesting diagnostics', async () => {
    await expect(getOrchestratorHealthSummaryAction()).rejects.toThrow('Redirect to /machines')

    expect(orchestratorDiagnosticsClient.healthSummary).not.toHaveBeenCalled()
  })

  it('allows authenticated server-rendered pages to check service availability for non-admins', async () => {
    await getOrchestratorPageHealth()

    expect(orchestratorDiagnosticsClient.healthSummary).toHaveBeenCalledTimes(1)
  })
})

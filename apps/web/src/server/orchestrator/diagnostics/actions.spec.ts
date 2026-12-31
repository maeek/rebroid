import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getOrchestratorPageHealth } from '../orchestrator-page-read'
import { getOrchestratorHealthSummaryAction } from './actions'
import { orchestratorDiagnosticsClient } from './client'

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }))
vi.mock('@/server/auth/session', () => ({ getSession }))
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
    getSession.mockResolvedValue({
      user: { ...account, isPlatformAdmin: false },
      identity: { userId: account.id, sessionId: 'test-session', sessionVersion: account.sessionVersion }
    })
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

import { describe, expect, it, vi } from 'vitest'
import { OrchestratorPageBoundary } from './orchestrator-page-boundary'
import { getOrchestratorPageHealth } from './orchestrator-page-read'
import { OrchestratorRequestError } from './request'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

vi.mock('./orchestrator-page-read', async importOriginal => ({
  ...(await importOriginal<typeof import('./orchestrator-page-read')>()),
  getOrchestratorPageHealth: vi.fn()
}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))

const health = (online: boolean) => ({ services: { orchestrator: { ok: online } } }) as OrchestratorHealth

describe('runtime page outage boundary', () => {
  it.each(['feature_disabled', 'feature_unsupported'])('shows the outage screen and warns on %s', async code => {
    vi.mocked(getOrchestratorPageHealth).mockResolvedValue(health(true))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const load = () => Promise.reject(new OrchestratorRequestError('off', 409, 'gate-ref', { code }))
    const fallback = (requestId?: string) => requestId
    expect(await OrchestratorPageBoundary({ load, children: () => 'ready', fallback })).toBe('gate-ref')
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('gate-ref'))
  })
})

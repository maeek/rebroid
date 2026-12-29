import { describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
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
  it('starts the read of the page before the health has answered', async () => {
    vi.mocked(getOrchestratorPageHealth).mockReturnValueOnce(new Promise(() => {}))
    const load = () => Promise.resolve('saved data')
    expect(await OrchestratorPageBoundary({ load, children: (data: string) => data, fallback: 'unavailable' })).toBe(
      'saved data'
    )
  })

  it('does not start a read for an account that lost its access', async () => {
    const refused = new Error('signed out')
    vi.mocked(getCurrentUser).mockRejectedValueOnce(refused)
    const load = vi.fn()
    await expect(OrchestratorPageBoundary({ load, children: () => 'ready', fallback: 'offline' })).rejects.toBe(refused)
    expect(load).not.toHaveBeenCalled()
  })

  it('does not wait for the read of the page or mount content when the orchestrator is offline', async () => {
    vi.mocked(getOrchestratorPageHealth).mockResolvedValueOnce(health(false))
    const load = () => new Promise(() => {})
    const children = vi.fn()
    expect(await OrchestratorPageBoundary({ load, children, fallback: 'One outage screen' })).toBe('One outage screen')
    expect(children).not.toHaveBeenCalled()
  })

  it('renders a single fallback when the health request fails', async () => {
    vi.mocked(getOrchestratorPageHealth).mockRejectedValueOnce(new OrchestratorRequestError('private host', 502))
    const load = () => new Promise(() => {})
    expect(await OrchestratorPageBoundary({ load, children: () => 'ready', fallback: 'unavailable' })).toBe(
      'unavailable'
    )
  })

  it('handles dependency failures after a successful health check and reloads on recovery', async () => {
    vi.mocked(getOrchestratorPageHealth).mockResolvedValue(health(true))
    const load = vi
      .fn()
      .mockRejectedValueOnce(new OrchestratorRequestError('private endpoint', 503))
      .mockResolvedValueOnce('saved data')
    const props = { load, children: (data: string) => data, fallback: 'unavailable' }
    expect(await OrchestratorPageBoundary(props)).toBe('unavailable')
    expect(await OrchestratorPageBoundary(props)).toBe('saved data')
  })

  it.each([401, 403, 404])('does not disguise status %s as a service outage', async status => {
    vi.mocked(getOrchestratorPageHealth).mockResolvedValue(health(true))
    const error = new OrchestratorRequestError('denied or missing', status)
    await expect(
      OrchestratorPageBoundary({ load: () => Promise.reject(error), children: () => 'ready', fallback: 'offline' })
    ).rejects.toBe(error)
  })

  it.each(['feature_disabled', 'feature_unsupported'])('shows the outage screen and warns on %s', async code => {
    vi.mocked(getOrchestratorPageHealth).mockResolvedValue(health(true))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const load = () => Promise.reject(new OrchestratorRequestError('off', 409, 'gate-ref', { code }))
    const fallback = (requestId?: string) => requestId
    expect(await OrchestratorPageBoundary({ load, children: () => 'ready', fallback })).toBe('gate-ref')
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('gate-ref'))
  })

  it('does not disguise any other conflict as a turned-off feature', async () => {
    vi.mocked(getOrchestratorPageHealth).mockResolvedValue(health(true))
    const error = new OrchestratorRequestError('conflict', 409, 'ref', { code: 'conflict' })
    await expect(
      OrchestratorPageBoundary({ load: () => Promise.reject(error), children: () => 'ready', fallback: 'offline' })
    ).rejects.toBe(error)
  })

  it('does not disguise programming errors as service outages', async () => {
    vi.mocked(getOrchestratorPageHealth).mockResolvedValue(health(true))
    const error = new Error('unexpected')
    await expect(
      OrchestratorPageBoundary({ load: () => Promise.reject(error), children: () => 'ready', fallback: 'offline' })
    ).rejects.toBe(error)
  })
})

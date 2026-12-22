import { describe, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readOrchestratorPage } from './orchestrator-page-read'
import { OrchestratorRequestError } from './request'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/observability/logger', () => ({ logger: { warn: vi.fn() } }))

const refusedAddress = (status: number) => new PublicActionError('Invalid machine.', { code: 'validation', status })
const read = (error: Error, allowMissing: boolean) =>
  readOrchestratorPage(() => Promise.reject(error), { allowMissing })

describe('a page read of one resource', () => {
  it('is missing when the orchestrator does not know it or its address is not valid', async () => {
    const missing = { ok: false, failure: { kind: 'missing' } }
    expect(await read(new OrchestratorRequestError('Not found', 404, 'r1'), true)).toMatchObject(missing)
    expect(await read(refusedAddress(400), true)).toMatchObject(missing)
    expect(await read(refusedAddress(404), true)).toMatchObject(missing)
  })

  it('throws both on a page that cannot be missing, and a refused account on every page', async () => {
    await expect(read(new OrchestratorRequestError('Not found', 404, 'r1'), false)).rejects.toThrow('Not found')
    await expect(read(refusedAddress(400), false)).rejects.toThrow('Invalid machine.')
    await expect(read(refusedAddress(403), true)).rejects.toThrow('Invalid machine.')
  })
})

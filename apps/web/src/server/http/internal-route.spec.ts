import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runInternalRoute } from './internal-route'

const secret = vi.hoisted(() => ({ valid: true }))
vi.mock('@/server/auth/internal-secret', () => ({ hasInternalSecret: () => secret.valid }))

const request = new Request('http://localhost/api/internal/test')

describe('runInternalRoute', () => {
  beforeEach(() => {
    secret.valid = true
  })

  it('answers 401 without the secret before reading input', async () => {
    secret.valid = false
    const input = vi.fn()
    const response = await runInternalRoute(request, { input, handle: () => new Response(null, { status: 204 }) })
    expect(response.status).toBe(401)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(input).not.toHaveBeenCalled()
  })
})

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

  it('answers 400 when the input is invalid', async () => {
    const handle = vi.fn()
    const response = await runInternalRoute(request, { input: () => null, handle })
    expect(response.status).toBe(400)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(handle).not.toHaveBeenCalled()
  })

  it('passes parsed input to the handler, or calls it without input', async () => {
    const withInput = await runInternalRoute(request, {
      input: () => 'owner-1',
      handle: owner => Response.json({ owner })
    })
    await expect(withInput.json()).resolves.toEqual({ owner: 'owner-1' })
    const withoutInput = await runInternalRoute(request, { handle: () => new Response(null, { status: 204 }) })
    expect(withoutInput.status).toBe(204)
  })
})

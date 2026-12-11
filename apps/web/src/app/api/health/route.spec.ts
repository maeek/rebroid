import { expect, it } from 'vitest'
import { GET } from './route'

it('reports liveness without build details', async () => {
  const response = GET()
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  await expect(response.json()).resolves.toEqual({ status: 'ok' })
})

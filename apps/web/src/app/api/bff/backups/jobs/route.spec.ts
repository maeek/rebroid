import { beforeEach, expect, it, vi } from 'vitest'
import { POST } from './route'

const mocks = vi.hoisted(() => ({ createBackup: vi.fn() }))

vi.mock('@/server/backups/backups-service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/backups/backups-service')>()),
  createBackup: mocks.createBackup
}))
vi.mock('@/server/backups/web-snapshot', () => ({ sendWebSnapshot: vi.fn() }))

const options = { includeUploads: true }

const post = (body: unknown) =>
  POST(
    new Request('https://localhost/api/bff/backups/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  )

beforeEach(() => {
  mocks.createBackup.mockReset()
  mocks.createBackup.mockResolvedValue({ id: 'job' })
})

it('starts a backup without a passphrase', async () => {
  const response = await post({ options, passphrase: '' })
  expect(response.status).toBe(200)
  expect(mocks.createBackup).toHaveBeenCalledWith({ options, passphrase: '' })
})

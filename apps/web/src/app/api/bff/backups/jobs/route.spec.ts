import { beforeEach, expect, it, vi } from 'vitest'
import { POST } from './route'

const mocks = vi.hoisted(() => ({ createBackup: vi.fn() }))

vi.mock('@/server/backups/backups-service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/backups/backups-service')>()),
  createBackup: mocks.createBackup
}))
vi.mock('@/server/backups/web-snapshot', () => ({ sendWebSnapshot: vi.fn() }))

const options = {
  includeDeviceData: false,
  skipUserFiles: true,
  profiles: 'all',
  deviceIds: null,
  runningDevices: 'skip',
  includeApks: true,
  includeExternalAdbKey: false
}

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

it('starts a backup with valid options and passphrase', async () => {
  const response = await post({ options, passphrase: 'twelve chars' })
  expect(response.status).toBe(200)
  expect(mocks.createBackup).toHaveBeenCalledWith({ options, passphrase: 'twelve chars' })
})

it('starts a backup without a passphrase', async () => {
  const response = await post({ options, passphrase: '' })
  expect(response.status).toBe(200)
  expect(mocks.createBackup).toHaveBeenCalledWith({ options, passphrase: '' })
})

it('rejects a short passphrase and unknown options before starting anything', async () => {
  expect((await post({ options, passphrase: 'too short' })).status).toBe(400)
  expect((await post({ options: { ...options, everything: true }, passphrase: 'twelve chars' })).status).toBe(400)
  expect(mocks.createBackup).not.toHaveBeenCalled()
})

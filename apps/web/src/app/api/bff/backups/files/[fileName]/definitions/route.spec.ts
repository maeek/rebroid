import { beforeEach, expect, it, vi } from 'vitest'
import { POST } from './route'

const mocks = vi.hoisted(() => ({ readBackupDefinitions: vi.fn() }))

vi.mock('@/server/backups/backups-service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/backups/backups-service')>()),
  readBackupDefinitions: mocks.readBackupDefinitions
}))
vi.mock('@/server/backups/web-snapshot', () => ({ sendWebSnapshot: vi.fn() }))

const fileName = 'rebroid-backup-20261213T100000Z.zip'

const post = (name: string, body: unknown) =>
  POST(
    new Request(`https://localhost/api/bff/backups/files/${encodeURIComponent(name)}/definitions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }),
    { params: Promise.resolve({ fileName: name }) }
  )

beforeEach(() => {
  mocks.readBackupDefinitions.mockReset()
  mocks.readBackupDefinitions.mockResolvedValue(new Response('zip'))
})

it('needs no passphrase for a readable backup', async () => {
  expect((await post(fileName, {})).status).toBe(200)
  expect(mocks.readBackupDefinitions).toHaveBeenCalledWith(fileName, undefined, expect.any(AbortSignal))
})

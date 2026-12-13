import { beforeEach, expect, it, vi } from 'vitest'
import { POST as startPreflight } from './preflights/route'
import { POST } from './route'

const mocks = vi.hoisted(() => ({ requestRestore: vi.fn(), startRestorePreflight: vi.fn() }))

vi.mock('@/server/backups/restore-service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/server/backups/restore-service')>()),
  requestRestore: mocks.requestRestore,
  startRestorePreflight: mocks.startRestorePreflight
}))

const input = {
  preflightId: '00000000-0000-4000-8000-000000000001',
  keepCurrentDeviceData: false,
  password: 'admin password',
  confirmation: 'RESTORE'
}

const send = (handler: (request: Request) => Promise<Response>, path: string, body: unknown) =>
  handler(
    new Request(`https://localhost${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  )

beforeEach(() => {
  vi.resetAllMocks()
  mocks.requestRestore.mockResolvedValue({ state: 'quiescing' })
  mocks.startRestorePreflight.mockResolvedValue({ id: input.preflightId, status: 'running' })
})

it('starts a console restore from a passed check', async () => {
  const response = await send(POST, '/api/bff/backups/restore', input)
  expect(response.status).toBe(200)
  expect(mocks.requestRestore).toHaveBeenCalledWith('console', input)
})

it('rejects a malformed restore request before re-verifying anything', async () => {
  expect((await send(POST, '/api/bff/backups/restore', { ...input, preflightId: 'nope' })).status).toBe(400)
  expect((await send(POST, '/api/bff/backups/restore', { ...input, entryPoint: 'setup' })).status).toBe(400)
  expect(mocks.requestRestore).not.toHaveBeenCalled()
})

it('checks only backup file names the orchestrator could have written', async () => {
  const preflights = '/api/bff/backups/restore/preflights'
  expect((await send(startPreflight, preflights, { fileName: '../web.sqlite', passphrase: 'secret' })).status).toBe(400)
  const fileName = 'rebroid-backup-20261213T100000Z.zip'
  expect((await send(startPreflight, preflights, { fileName, passphrase: 'secret' })).status).toBe(200)
  expect(mocks.startRestorePreflight).toHaveBeenCalledWith('console', { fileName, passphrase: 'secret' })
  expect((await send(startPreflight, preflights, { fileName, passphrase: '' })).status).toBe(200)
  expect(mocks.startRestorePreflight).toHaveBeenLastCalledWith('console', { fileName, passphrase: '' })
})

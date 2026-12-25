import { beforeEach, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { readWhileOn, requireFeature } from '../features'
import { remoteDesktopsClient as client } from './client'
import { readRemoteDesktop, readRemoteDesktops } from './reads'
import type { PublicUser } from '@/shared/contracts/auth-user'

vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('../features', () => ({ readWhileOn: vi.fn(), requireFeature: vi.fn() }))
vi.mock('./client', () => ({ remoteDesktopsClient: { list: vi.fn(), get: vi.fn() } }))

const id = '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e01'
const caller = { userId: 'user-1', scope: 'owner' }
const signIn = (view: boolean) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'user-1',
    isPlatformAdmin: false,
    effectivePermissions: { 'remote-desktops:view': view }
  } as unknown as PublicUser)

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(readWhileOn).mockImplementation((_key, read) => read())
  vi.mocked(client.list).mockResolvedValue({ remoteDesktops: [], available: false })
  signIn(true)
})

it('asks for what the account may see', async () => {
  expect(await readRemoteDesktops()).toEqual({ remoteDesktops: [], available: false })
  expect(client.list).toHaveBeenCalledWith(caller)
  await readRemoteDesktop(id)
  expect(client.get).toHaveBeenCalledWith(caller, id)
})

it('needs the permission to view', async () => {
  signIn(false)
  await expect(readRemoteDesktops()).rejects.toMatchObject({ status: 403 })
  await expect(readRemoteDesktop(id)).rejects.toMatchObject({ status: 403 })
})

it('lists nothing while the feature is off, and refuses to read one', async () => {
  vi.mocked(readWhileOn).mockImplementation(async (_key, _read, off) => off)
  vi.mocked(requireFeature).mockRejectedValue(
    new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
  )
  expect(await readRemoteDesktops()).toEqual({ remoteDesktops: [], available: true })
  await expect(readRemoteDesktop(id)).rejects.toMatchObject({ status: 404 })
  expect(client.list).not.toHaveBeenCalled()
})

it('refuses an id that is not a UUID', async () => {
  await expect(readRemoteDesktop('../platform')).rejects.toMatchObject({ status: 400 })
  expect(client.get).not.toHaveBeenCalled()
})

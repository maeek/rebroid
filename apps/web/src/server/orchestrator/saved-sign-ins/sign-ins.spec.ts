import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { createSavedSignIn, deleteSavedSignIn, readSavedSignIns } from './sign-ins'
import type { PublicUser } from '@/shared/contracts/auth-user'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('../features', () => ({
  requireFeature: vi.fn(),
  readWhileOn: (_feature: string, read: () => unknown) => read()
}))

const saved = {
  id: '5b1d7c40-3f2a-4e6b-9c8d-1a2b3c4d5e01',
  name: 'Work account',
  username: 'anna',
  domain: '',
  secret: 'password',
  createdAt: '2026-12-25T10:00:00.000Z',
  updatedAt: '2026-12-25T10:00:00.000Z'
}
const input = { name: 'Work account', username: 'anna', secret: { type: 'password', password: 'test-password' } }
const fetchMock = vi.fn()
const signIn = (...names: string[]) =>
  vi.mocked(getCurrentUser).mockResolvedValue({
    id: 'user-1',
    name: 'Alex',
    username: 'alex',
    isPlatformAdmin: false,
    effectivePermissions: Object.fromEntries(names.map(name => [name, true]))
  } as unknown as PublicUser)
const lastRequest = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { path: new URL(url).pathname, owner: new Headers(init.headers).get('x-rebroid-sign-in-owner'), init }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  signIn('remote-desktops:view')
})
afterEach(() => vi.unstubAllGlobals())

it('reads the sign-ins of the account that asks', async () => {
  fetchMock.mockResolvedValue(Response.json({ signIns: [saved] }))
  expect(await readSavedSignIns()).toEqual({ signIns: [saved] })
  expect(lastRequest()).toMatchObject({ path: '/api/v1/saved-sign-ins', owner: 'user-1' })
})

it('saves one and writes only its name into the audit log', async () => {
  fetchMock.mockResolvedValue(Response.json(saved, { status: 201 }))
  expect(await createSavedSignIn(input)).toEqual(saved)
  expect(JSON.parse(String(lastRequest().init.body))).toMatchObject(input)
  expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ action: 'saved_sign_in.create', resourceLabel: 'Work account' })
  )
  expect(JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)).not.toMatch(/test-password|anna/)
})

it('needs the right to remote desktops, except to delete', async () => {
  signIn()
  await expect(readSavedSignIns()).rejects.toMatchObject({ status: 403 })
  await expect(createSavedSignIn(input)).rejects.toMatchObject({ status: 403 })
  expect(fetchMock).not.toHaveBeenCalled()
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
  await deleteSavedSignIn(saved.id)
  expect(lastRequest()).toMatchObject({ path: `/api/v1/saved-sign-ins/${saved.id}`, owner: 'user-1' })
})

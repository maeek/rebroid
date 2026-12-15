import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { keepCurrentLocaleAction, setLoginLocaleAction, updateCurrentLocaleAction } from './locale-actions'
import type { PublicUser } from '@/shared/contracts/auth-user'

const setCookie = vi.fn()

vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ set: setCookie }) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => 'request-id' }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: { updateOwnProfile: vi.fn(), keepCurrentLocale: vi.fn() } }))

const user = { id: 'user-1', locale: 'pl', localeSource: 'user' } as PublicUser

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getCurrentUser).mockResolvedValue({ id: 'user-1' } as Awaited<ReturnType<typeof getCurrentUser>>)
  vi.mocked(userService.updateOwnProfile).mockResolvedValue(user)
  vi.mocked(userService.keepCurrentLocale).mockResolvedValue(user)
})

const unsupported = [
  ['an unsupported language', 'de'],
  ['a regional tag', 'pl-PL'],
  ['no language', undefined]
]

describe('updateCurrentLocaleAction', () => {
  it("saves the signed-in user's language and remembers it in this browser", async () => {
    await expect(updateCurrentLocaleAction('pl')).resolves.toMatchObject({ ok: true, data: { locale: 'pl' } })
    expect(userService.updateOwnProfile).toHaveBeenCalledWith('user-1', { locale: 'pl' })
    expect(setCookie).toHaveBeenCalledWith('rebroid-locale', 'pl', expect.objectContaining({ path: '/' }))
  })

  it.each(unsupported)('rejects %s without saving', async (_, locale) => {
    await expect(updateCurrentLocaleAction(locale as 'pl')).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(userService.updateOwnProfile).not.toHaveBeenCalled()
    expect(setCookie).not.toHaveBeenCalled()
  })

  it('requires a signed-in user', async () => {
    vi.mocked(getCurrentUser).mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))
    await expect(updateCurrentLocaleAction('pl')).resolves.toMatchObject({
      ok: false,
      error: { code: 'unauthenticated' }
    })
    expect(setCookie).not.toHaveBeenCalled()
  })
})

describe('keepCurrentLocaleAction', () => {
  it("keeps the signed-in user's language as their choice", async () => {
    await expect(keepCurrentLocaleAction()).resolves.toMatchObject({ ok: true, data: { localeSource: 'user' } })
    expect(userService.keepCurrentLocale).toHaveBeenCalledWith('user-1')
  })
})

describe('setLoginLocaleAction', () => {
  it('remembers the language in this browser without an account', async () => {
    await expect(setLoginLocaleAction('pl')).resolves.toMatchObject({ ok: true, data: { locale: 'pl' } })
    expect(setCookie).toHaveBeenCalledWith('rebroid-locale', 'pl', expect.objectContaining({ path: '/' }))
    expect(getCurrentUser).not.toHaveBeenCalled()
    expect(userService.updateOwnProfile).not.toHaveBeenCalled()
  })

  it.each(unsupported)('rejects %s', async (_, locale) => {
    await expect(setLoginLocaleAction(locale as 'pl')).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(setCookie).not.toHaveBeenCalled()
  })
})

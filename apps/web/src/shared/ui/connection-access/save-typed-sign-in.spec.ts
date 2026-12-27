import { QueryClient } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { saveTypedSignIn, type TypedSignIn } from './save-typed-sign-in'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const route = '/api/bff/saved-sign-ins'
const password = 'test-password'
const choose = vi.fn<(id: string) => Promise<unknown>>()
const save = (typed: TypedSignIn, options: Partial<Parameters<typeof saveTypedSignIn>[2]> = {}) =>
  saveTypedSignIn(new QueryClient(), typed, {
    protocol: 'ssh',
    connection: 'Office PC',
    replaces: null,
    choose,
    ...options
  })
const lastInput = () => vi.mocked(sendBff).mock.calls[0]?.[1]

beforeEach(() => {
  choose.mockReset().mockResolvedValue(undefined)
  vi.mocked(sendBff).mockReset().mockResolvedValue({ id: 'new' })
  vi.mocked(getBff)
    .mockReset()
    .mockResolvedValue({ signIns: [{ id: 'one', name: 'Work', username: 'anna', domain: 'CORP', secret: 'password' }] })
})

it.each([
  ['the user and the connection', { username: ' anna ' }, 'Office PC', 'anna (Office PC)'],
  ['the connection without a user name', {}, 'Office PC', 'Office PC'],
  ['the connection where both are too long', { username: 'a'.repeat(100) }, 'b'.repeat(120), 'b'.repeat(120)]
])('names it after %s', async (_name, typed, connection, name) => {
  expect(await save({ ...typed, password }, { connection })).toBe('new')
  expect(lastInput()).toMatchObject({ name })
  expect(choose).toHaveBeenCalledExactlyOnceWith('new')
})

it('leaves the user name of a replaced one alone where the protocol has none', async () => {
  expect(await save({ password }, { protocol: 'vnc', replaces: 'one' })).toBe('one')
  expect(sendBff).toHaveBeenCalledExactlyOnceWith(
    `${route}/one`,
    { name: 'Work', username: 'anna', domain: 'CORP', secret: { type: 'password', password } },
    'PATCH'
  )
  expect(choose).not.toHaveBeenCalled()
})

it('saves a new one in the place of one that was deleted', async () => {
  expect(await save({ username: 'anna', password }, { replaces: 'gone' })).toBe('new')
  expect(sendBff).toHaveBeenCalledExactlyOnceWith(route, expect.objectContaining({ name: 'anna (Office PC)' }))
  expect(choose).toHaveBeenCalledExactlyOnceWith('new')
})

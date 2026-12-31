import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { serverAction } from './server-action'

vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers({ 'x-request-id': 'request-1' })) }))

const access = vi.fn(() => Promise.resolve({ owner: 'admin' }))
const run = vi.fn((input: { name: string }, account: { owner: string }) =>
  Promise.resolve(`${input.name} of ${account.owner}`)
)
const rename = serverAction({
  access,
  input: z.strictObject({ name: z.string().trim().min(1) }),
  invalid: { fieldMessages: { name: 'Enter a name.' } },
  run,
  failure: 'Could not rename it.'
})

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined))
afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

it('runs with the checked input and the account that may do it', async () => {
  await expect(rename({ name: ' Pixel ' })).resolves.toMatchObject({ ok: true, data: 'Pixel of admin' })
})

it('says nothing about the input to an account that may not do it', async () => {
  access.mockRejectedValueOnce(new PublicActionError('Not yours.', { code: 'forbidden', status: 403 }))
  await expect(rename({ name: '' })).resolves.toEqual({
    ok: false,
    error: expect.objectContaining({ code: 'forbidden', message: 'Not yours.' }) as unknown,
    requestId: 'request-1'
  })
  expect(run).not.toHaveBeenCalled()
})

it('names the refused fields and runs nothing', async () => {
  await expect(rename({ name: '', extra: 1 } as never)).resolves.toMatchObject({
    ok: false,
    error: {
      code: 'validation',
      fieldErrors: { name: ['Enter a name.'], extra: ['Remove this unsupported field.'] }
    }
  })
  expect(run).not.toHaveBeenCalled()
})

it('keeps the text of an unexpected error to itself', async () => {
  run.mockRejectedValueOnce(new Error('secret path'))
  await expect(rename({ name: 'Pixel' })).resolves.toMatchObject({
    ok: false,
    error: { code: 'internal', message: 'Could not rename it.' }
  })
})

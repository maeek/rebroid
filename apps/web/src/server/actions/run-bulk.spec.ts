import { beforeEach, expect, it, vi } from 'vitest'
import { actionOk } from '@/shared/actions/action-result'
import { bulkRequestLimit } from '@/shared/actions/bulk-action-results'
import { runBulk } from './run-bulk'

vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers({ 'x-request-id': 'request-1' })) }))

const range = (length: number) => Array.from({ length }, (_, index) => index)

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

it.each([
  ['a value that is not a list', { length: 1, 0: 'a' }],
  ['a string', 'abc'],
  ['nothing', undefined],
  ['an empty list', []],
  ['a list over the limit', range(bulkRequestLimit + 1)]
])('refuses %s before any item runs', async (_, items) => {
  const perform = vi.fn(() => Promise.resolve(actionOk(undefined)))
  await expect(runBulk(items as unknown[], perform)).resolves.toMatchObject({
    ok: false,
    error: { code: 'validation', message: 'Select between 1 and 500 items.' }
  })
  expect(perform).not.toHaveBeenCalled()
})

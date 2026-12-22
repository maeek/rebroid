import { redirect } from 'next/navigation'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PublicActionError } from '@/server/errors/public-action-error'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { bulkRequestLimit } from '@/shared/actions/bulk-action-results'
import { runBulk } from './run-bulk'
import type { ActionResult } from '@/shared/actions/action-result'

vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers({ 'x-request-id': 'request-1' })) }))

const range = (length: number) => Array.from({ length }, (_, index) => index)
const after = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('returns the results in request order, whichever item finishes first', async () => {
  const outcome = runBulk([30, 10, 20], async ms => {
    await after(ms)
    return ms === 10 ? actionError({ message: 'In use.', code: 'conflict' }) : actionOk(ms)
  })
  await vi.runAllTimersAsync()
  await expect(outcome).resolves.toEqual({
    ok: true,
    requestId: 'request-1',
    data: [actionOk(30), actionError({ message: 'In use.', code: 'conflict' }), actionOk(20)]
  })
})

it.each([
  [undefined, 6],
  [{ concurrency: 1 }, 1]
])('with options %j, runs at most %i items at once', async (options, limit) => {
  let running = 0
  let most = 0
  const outcome = runBulk(
    range(15),
    async item => {
      most = Math.max(most, ++running)
      await after(5)
      running--
      return actionOk(item)
    },
    options
  )
  await vi.runAllTimersAsync()
  await expect(outcome).resolves.toMatchObject({ data: range(15).map(data => ({ ok: true, data })) })
  expect(most).toBe(limit)
})

it('starts nothing after 20 s and answers with the items that ran', async () => {
  const perform = vi.fn(async (item: number) => {
    await after(8_000)
    return actionOk(item)
  })
  const outcome = runBulk(range(20), perform, { concurrency: 2 })
  await vi.runAllTimersAsync()
  // Starts at 0, 8 and 16 s, two items each time.
  await expect(outcome).resolves.toMatchObject({ data: range(6).map(data => ({ ok: true, data })) })
  expect(perform).toHaveBeenCalledTimes(6)
})

it('always runs one item, however long it takes', async () => {
  const outcome = runBulk(
    range(3),
    async item => {
      await after(120_000)
      return actionOk(item)
    },
    { concurrency: 1 }
  )
  await vi.runAllTimersAsync()
  await expect(outcome).resolves.toMatchObject({ ok: true, data: [{ ok: true, data: 0 }] })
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

it('accepts a list as long as the limit', async () => {
  const outcome = await runBulk(range(bulkRequestLimit), item => Promise.resolve(actionOk(item)))
  expect(outcome.ok && outcome.data).toHaveLength(bulkRequestLimit)
})

it('turns an item that throws into that item’s own failure', async () => {
  const outcome = await runBulk(['fine', 'refused', 'broken'], item => {
    if (item === 'refused') throw new PublicActionError('Not yours.', { code: 'forbidden', status: 403 })
    if (item === 'broken') return Promise.reject(new Error('database password is secret'))
    return Promise.resolve(actionOk(item))
  })
  expect(outcome).toMatchObject({
    ok: true,
    data: [
      { ok: true, data: 'fine' },
      { ok: false, error: { code: 'forbidden', message: 'Not yours.' } },
      { ok: false, error: { code: 'internal', messageKey: 'errors.action.failed' } }
    ]
  })
  expect(JSON.stringify(outcome)).not.toContain('secret')
})

it('rethrows a redirect once the running items finished, and starts no more', async () => {
  const started: number[] = []
  const finished: number[] = []
  const outcome = runBulk(
    range(10),
    async (item): Promise<ActionResult<number>> => {
      started.push(item)
      await after(item === 1 ? 10 : 50)
      if (item === 1) redirect('/login')
      finished.push(item)
      return actionOk(item)
    },
    { concurrency: 3 }
  )
  const rejected = vi.fn()
  outcome.catch(rejected)
  await vi.advanceTimersByTimeAsync(20)
  expect(rejected).not.toHaveBeenCalled()
  await vi.runAllTimersAsync()
  await expect(outcome).rejects.toMatchObject({ digest: expect.stringContaining('/login') as string })
  expect(started).toEqual([0, 1, 2])
  expect(finished).toEqual([0, 2])
})

import { renderHook } from '@testing-library/react'
import { redirect } from 'next/navigation'
import { expect, it, vi } from 'vitest'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { actionError, ActionResultError, actionOk } from '@/shared/actions/action-result'
import { bulkRequestLimit } from '@/shared/actions/bulk-action-results'
import { needsRefreshAfterBulk, runBulkAction, runBulkItems } from './run-bulk-action'
import type { ActionResult } from '@/shared/actions/action-result'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

type Answer = ActionResult<ActionResult<string>[]>

const failureText = () => renderHook(() => useFailureText()).result.current
const titles = { successTitle: 'Deleted', failureTitle: 'Some were not deleted' }
const items = ['a', 'b', 'c', 'd'].map(id => ({ id }))
const refused = actionError({ message: 'In use.', code: 'conflict' })
const saved = (...ids: string[]) => ids.map(id => actionOk(id))

it('sends the rest until every item has a result, and reports each as it arrives', async () => {
  const perform = vi
    .fn<(items: string[]) => Promise<Answer>>()
    .mockResolvedValueOnce(actionOk([actionOk('a'), refused]))
    .mockResolvedValueOnce(actionOk(saved('c')))
    .mockResolvedValueOnce(actionOk(saved('d')))
  const onResult = vi.fn()
  const results = await runBulkItems(['a', 'b', 'c', 'd'], perform, onResult)
  expect(perform.mock.calls).toEqual([[['a', 'b', 'c', 'd']], [['c', 'd']], [['d']]])
  expect(results).toEqual([actionOk('a'), refused, ...saved('c', 'd')])
  expect(onResult.mock.calls).toEqual(results.map((result, index) => [result, index]))
})

it('splits a list longer than one request may name', async () => {
  const ids = Array.from({ length: bulkRequestLimit * 2 + 1 }, (_, index) => String(index))
  const sizes: number[] = []
  const results = await runBulkItems(ids, part => {
    sizes.push(part.length)
    return Promise.resolve(actionOk(saved(...part)))
  })
  expect(sizes).toEqual([bulkRequestLimit, bulkRequestLimit, 1])
  expect(results).toEqual(saved(...ids))
})

it('ignores results beyond the items it sent', async () => {
  const perform = vi.fn(() => Promise.resolve(actionOk(saved('a', 'b', 'c'))))
  await expect(runBulkItems(['a', 'b'], perform)).resolves.toEqual(saved('a', 'b'))
  expect(perform).toHaveBeenCalledOnce()
})

it('sends nothing for an empty list', async () => {
  const perform = vi.fn(() => Promise.resolve(actionOk(saved())))
  await expect(runBulkItems([], perform)).resolves.toEqual([])
  expect(perform).not.toHaveBeenCalled()
})

it('fails the items when an answer holds no results, without asking again', async () => {
  const perform = vi.fn(() => Promise.resolve(actionOk(saved())))
  const results = await runBulkItems(['a', 'b'], perform)
  expect(perform).toHaveBeenCalledOnce()
  const failure = { status: 'rejected', reason: { failure: { messageKey: 'errors.action.failed' } } }
  expect(results).toMatchObject([failure, failure])
})

it.each([
  [
    'is refused',
    () => Promise.resolve(refused),
    { status: 'rejected', reason: new ActionResultError({ message: 'In use.', code: 'conflict', requestId: 'local' }) }
  ],
  ['is lost', () => Promise.reject(new Error('offline')), { status: 'rejected', reason: new Error('offline') }]
])('keeps the first results when a later request %s, and sends no more', async (_, answer, failure) => {
  const perform = vi
    .fn<(items: string[]) => Promise<Answer>>()
    .mockResolvedValueOnce(actionOk(saved('a')))
    .mockImplementationOnce(answer)
  const onResult = vi.fn()
  await expect(runBulkItems(['a', 'b', 'c'], perform, onResult)).resolves.toEqual([actionOk('a'), failure, failure])
  expect(perform).toHaveBeenCalledTimes(2)
  expect(onResult).toHaveBeenCalledTimes(3)
})

const lost = { status: 'rejected' as const, reason: new Error('offline') }
it.each([
  ['every item succeeded', saved('a', 'b'), false],
  ['one item was refused', [actionOk('a'), refused], false],
  ['every item was refused', [refused, refused], true],
  ['a later request failed', [actionOk('a'), lost], true]
])('says whether the page needs a refresh when %s', (_, results, expected) => {
  expect(needsRefreshAfterBulk(results)).toBe(expected)
})

it('passes a redirect on instead of reporting it as a failure', async () => {
  const perform = vi.fn((): Promise<Answer> => new Promise(() => redirect('/login')))
  await expect(runBulkAction(failureText(), items, perform, titles)).rejects.toMatchObject({
    digest: expect.stringContaining('/login') as string
  })
  expect(perform).toHaveBeenCalledOnce()
  expect(toast).not.toHaveBeenCalled()
})

it('shows one toast for all requests and returns the values of the items that succeeded', async () => {
  const perform = vi
    .fn<(items: { id: string }[]) => Promise<Answer>>()
    .mockResolvedValueOnce(actionOk([actionOk('A'), refused]))
    .mockResolvedValueOnce(actionOk(saved('C', 'D')))
  const onResult = vi.fn()
  const outcome = await runBulkAction(failureText(), items, perform, titles, onResult)
  expect(outcome.succeededIds).toEqual(new Set(['a', 'c', 'd']))
  expect(outcome.values).toEqual(
    new Map([
      ['a', 'A'],
      ['c', 'C'],
      ['d', 'D']
    ])
  )
  expect(outcome.results).toHaveLength(4)
  expect(onResult).toHaveBeenCalledTimes(4)
  expect(toast).toHaveBeenCalledExactlyOnceWith({
    variant: 'danger',
    title: 'Some were not deleted',
    description: '3 succeeded, 1 failed. It changed or is in use. Refresh and try again. In use.'
  })
})

it('deselects what worked, by the ids of the grid, and refreshes only when the server has not', async () => {
  const deselect = vi.fn()
  const refresh = vi.fn()
  const files = [{ path: '/a' }, { path: '/b' }]
  const ending = { ...titles, deselect, refresh, rowId: ({ path }: { path: string }) => path }
  const first = await runBulkAction(
    failureText(),
    files,
    () => Promise.resolve(actionOk([actionOk('A'), refused])),
    ending
  )
  expect(first.succeeded).toEqual([files[0]])
  expect(deselect).toHaveBeenCalledExactlyOnceWith(new Set(['/a']))
  expect(refresh).not.toHaveBeenCalled()

  await runBulkAction(failureText(), files, () => Promise.reject(new Error('offline')), ending)
  expect(refresh).toHaveBeenCalledOnce()
})

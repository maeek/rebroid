import { renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useFailureText } from '@/hooks/use-failure-text'
import { actionError, actionOk } from './action-result'
import { successfulBulkIds, summarizeBulkResults } from './bulk-action-results'

const failureText = () => renderHook(() => useFailureText()).result.current

it('keeps item order across settled, structured, and rejected results', async () => {
  const items = ['a', 'b', 'c', 'd'].map(id => ({ id }))
  const [failed, succeeded, rejected] = await Promise.allSettled([
    Promise.resolve(actionError({ message: 'Unavailable.' }, 'first-ref')),
    Promise.resolve(actionOk('saved')),
    Promise.reject(new Error('offline'))
  ])
  const results = [actionOk('saved'), failed, succeeded, rejected]
  expect([...successfulBulkIds(items, results)]).toEqual(['a', 'c'])
  expect(summarizeBulkResults(failureText(), results, 'Done', 'Some failed')).toEqual({
    title: 'Some failed',
    description: '2 succeeded, 2 failed. Something went wrong. Unavailable. Reference: first-ref',
    variant: 'danger'
  })
})

it('returns the operation title on complete success', () => {
  expect(summarizeBulkResults(failureText(), [actionOk(undefined)], 'Selected triggers deleted', 'Failed')).toEqual({
    title: 'Selected triggers deleted'
  })
})

it.each([
  ['Failed to fetch', 'Could not reach the server.'],
  [
    'An error occurred in the Server Components render',
    'Something went wrong. The server did not return details for this failure.'
  ],
  ['   ', 'Something went wrong. The server did not return details for this failure.']
])('preserves a support reference when normalizing %j', (message, display) => {
  expect(
    summarizeBulkResults(failureText(), [actionError({ message }, 'support-id')], 'Done', 'Failed').description
  ).toBe(display + ' Reference: support-id')
  expect(summarizeBulkResults(failureText(), [actionError({ message })], 'Done', 'Failed').description).toBe(display)
})

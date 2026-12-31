import { expect, it, vi } from 'vitest'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { needsRefreshAfterBulk } from './run-bulk-action'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const refused = actionError({ message: 'In use.', code: 'conflict' })
const saved = (...ids: string[]) => ids.map(id => actionOk(id))

const lost = { status: 'rejected' as const, reason: new Error('offline') }
it.each([
  ['every item succeeded', saved('a', 'b'), false],
  ['one item was refused', [actionOk('a'), refused], false],
  ['every item was refused', [refused, refused], true],
  ['a later request failed', [actionOk('a'), lost], true]
])('says whether the page needs a refresh when %s', (_, results, expected) => {
  expect(needsRefreshAfterBulk(results)).toBe(expected)
})

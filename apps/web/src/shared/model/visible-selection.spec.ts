import { expect, it } from 'vitest'
import { retainVisibleSelectedIds } from './visible-selection'

it('retains only selected ids still present in visible rows', () => {
  const selectedIds = retainVisibleSelectedIds(['a', 'c'], new Set(['a', 'b', 'c']))

  expect([...selectedIds]).toEqual(['a', 'c'])
})

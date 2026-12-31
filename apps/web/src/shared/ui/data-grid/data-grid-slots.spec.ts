import { describe, expect, it } from 'vitest'
import { getColumnLabel } from './data-grid-slots'

describe('getColumnLabel', () => {
  it('is nothing for a header that is no text', () => {
    expect(getColumnLabel({ header: () => null })).toBeUndefined()
    expect(getColumnLabel({ header: '' })).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { markSubjectOf } from './mark-subject'

describe('the mark of a machine', () => {
  it('is the penguin for every Linux distribution and the desktop without a known icon', () => {
    expect(markSubjectOf('ubuntu')).toBe('linux')
    expect(markSubjectOf('windows')).toBe('windows')
    expect(markSubjectOf(null)).toBe('desktop')
    expect(markSubjectOf('dropped-later')).toBe('desktop')
  })
})

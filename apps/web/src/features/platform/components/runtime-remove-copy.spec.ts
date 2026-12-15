import { describe, expect, it } from 'vitest'
import { removeResourceCopy } from './runtime-remove-copy'

describe('removeResourceCopy', () => {
  it('names a single resource', () => {
    expect(removeResourceCopy('image', ['redroid:13'])).toEqual({
      title: 'Remove “redroid:13”?',
      confirmLabel: 'Remove image'
    })
  })

  it('counts several or no resources', () => {
    expect(removeResourceCopy('volume', ['a', 'b'])).toEqual({
      title: 'Remove 2 volumes?',
      confirmLabel: 'Remove volumes'
    })
    expect(removeResourceCopy('network', [])).toEqual({ title: 'Remove 0 networks?', confirmLabel: 'Remove networks' })
  })
})

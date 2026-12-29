import { describe, expect, it } from 'vitest'
import { imageCreatedAt } from './image-created-at'

describe('imageCreatedAt', () => {
  it('takes the fixed dates of reproducible builds for no date', () => {
    for (const createdAt of ['1970-01-01T00:00:00.000Z', '1980-01-01T00:00:01Z', '0001-01-01T00:00:00Z', ''])
      expect(imageCreatedAt({ createdAt })).toBeNull()
    expect(imageCreatedAt({ createdAt: '2026-01-01T10:00:00.000Z' })).toBe('2026-01-01T10:00:00.000Z')
  })
})

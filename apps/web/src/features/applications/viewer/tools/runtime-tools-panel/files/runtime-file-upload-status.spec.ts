import { describe, expect, it } from 'vitest'
import { isUploadActive } from './use-runtime-file-uploads'

describe('isUploadActive', () => {
  it.each([
    ['queued', true],
    ['uploading', true],
    ['completed', false],
    ['canceled', false],
    ['conflict', false],
    ['failed', false]
  ] as const)('treats %s as active: %s', (status, expected) => {
    expect(isUploadActive({ status })).toBe(expected)
  })
})

import { describe, expect, it } from 'vitest'
import { storagePoolPathIssue } from './storage-pool-input'

describe('storage pool input', () => {
  it('accepts absolute paths without parent segments or control characters', () => {
    expect(storagePoolPathIssue('/var/lib/images')).toBeNull()
    expect(storagePoolPathIssue('/a..b/c')).toBeNull()
    expect(storagePoolPathIssue('')).toBe('pathRequired')
    expect(storagePoolPathIssue('images')).toBe('pathNotAbsolute')
    expect(storagePoolPathIssue('/a/../b')).toBe('pathInvalid')
    expect(storagePoolPathIssue('/a\nb')).toBe('pathInvalid')
    expect(storagePoolPathIssue(`/${'a'.repeat(4096)}`)).toBe('pathInvalid')
  })
})

import { describe, expect, it } from 'vitest'
import { isStoragePoolTargetPath, storagePoolNameIssue, storagePoolPathIssue } from './storage-pool-input'

describe('storage pool input', () => {
  it('accepts libvirt-safe names and refuses the rest', () => {
    expect(storagePoolNameIssue('images')).toBeNull()
    expect(storagePoolNameIssue('a.b_c-1')).toBeNull()
    expect(storagePoolNameIssue('')).toBe('nameRequired')
    expect(storagePoolNameIssue('-x')).toBe('nameInvalid')
    expect(storagePoolNameIssue('a/b')).toBe('nameInvalid')
    expect(storagePoolNameIssue('a'.repeat(65))).toBe('nameInvalid')
  })

  it('accepts absolute paths without parent segments or control characters', () => {
    expect(storagePoolPathIssue('/var/lib/images')).toBeNull()
    expect(storagePoolPathIssue('/a..b/c')).toBeNull()
    expect(storagePoolPathIssue('')).toBe('pathRequired')
    expect(storagePoolPathIssue('images')).toBe('pathNotAbsolute')
    expect(storagePoolPathIssue('/a/../b')).toBe('pathInvalid')
    expect(storagePoolPathIssue('/a\nb')).toBe('pathInvalid')
    expect(isStoragePoolTargetPath(`/${'a'.repeat(4096)}`)).toBe(false)
  })
})

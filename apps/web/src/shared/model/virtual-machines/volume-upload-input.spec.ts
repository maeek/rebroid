import { describe, expect, it } from 'vitest'
import { maxVolumeUploadBytes, volumeUploadFileIssue, volumeUploadNameIssue } from './volume-upload-input'

describe('volume upload input', () => {
  it('refuses unsafe names', () => {
    expect(volumeUploadNameIssue('')).toBe('nameRequired')
    expect(volumeUploadNameIssue('../a.iso')).toBe('nameInvalid')
    expect(volumeUploadNameIssue('a b.iso')).toBe('nameInvalid')
    expect(volumeUploadNameIssue('a..iso')).toBe('nameInvalid')
    expect(volumeUploadNameIssue('a.vmdk')).toBe('extensionInvalid')
    expect(volumeUploadNameIssue('a.iso')).toBeNull()
  })

  it('limits the file size', () => {
    expect(volumeUploadFileIssue(0)).toBe('empty')
    expect(volumeUploadFileIssue(maxVolumeUploadBytes + 1)).toBe('tooLarge')
    expect(volumeUploadFileIssue(10)).toBeNull()
  })
})

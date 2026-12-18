import { describe, expect, it } from 'vitest'
import {
  maxVolumeUploadBytes,
  suggestedVolumeName,
  volumeUploadFileIssue,
  volumeUploadFormat,
  volumeUploadNameIssue
} from './volume-upload-input'

describe('volume upload input', () => {
  it('reads the format from the extension', () => {
    expect(volumeUploadFormat('a.qcow2')).toBe('qcow2')
    expect(volumeUploadFormat('a.IMG')).toBe('raw')
    expect(volumeUploadFormat('a.raw')).toBe('raw')
    expect(volumeUploadFormat('debian-12.iso')).toBe('iso')
    expect(volumeUploadFormat('a.vmdk')).toBeNull()
    expect(volumeUploadFormat('qcow2')).toBeNull()
  })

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

  it('suggests a safe name from a file name', () => {
    expect(suggestedVolumeName('My Disk (1).qcow2')).toBe('My-Disk-1-.qcow2')
    expect(suggestedVolumeName('..hidden.iso')).toBe('hidden.iso')
  })
})

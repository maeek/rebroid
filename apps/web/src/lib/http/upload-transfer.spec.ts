import { describe, expect, it } from 'vitest'
import { createUploadRateMeter, uploadTransferDetails } from './upload-transfer'

const mb = 1024 * 1024

describe('createUploadRateMeter', () => {
  it('drops to the recent rate once the fast start leaves the window', () => {
    const sample = createUploadRateMeter()
    sample(0, 0)
    sample(10 * mb, 1000)
    sample(20 * mb, 2000)
    sample(21 * mb, 5000)
    expect(sample(22 * mb, 6000)).toBe(0.5 * mb)
  })
})

describe('uploadTransferDetails', () => {
  it('shows sizes, rate and time left', () => {
    expect(uploadTransferDetails({ loadedBytes: 12.4 * mb, totalBytes: 44.1 * mb, bytesPerSecond: 1.6 * mb })).toEqual([
      '12.4 of 44.1 MB',
      '1.6 MB/s',
      '20 s left'
    ])
  })

  it('can leave sizes out and rounds long waits to minutes', () => {
    expect(
      uploadTransferDetails(
        { loadedBytes: 0, totalBytes: 100 * mb, bytesPerSecond: 512 * 1024 },
        { includeSizes: false }
      )
    ).toEqual(['512 KB/s', '4 min left'])
  })
})

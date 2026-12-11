import { describe, expect, it } from 'vitest'
import { createUploadRateMeter, formatTransferRate, uploadTransferDetails } from './upload-transfer'

const mb = 1024 * 1024

describe('createUploadRateMeter', () => {
  it('waits for a second of samples before reporting a rate', () => {
    const sample = createUploadRateMeter()
    expect(sample(4 * mb, 0)).toBeNull()
    expect(sample(5 * mb, 500)).toBeNull()
    expect(sample(6 * mb, 1000)).toBe(2 * mb)
  })

  it('measures from the first sample so the initial buffer burst is ignored', () => {
    const sample = createUploadRateMeter()
    sample(8 * mb, 100)
    expect(sample(10 * mb, 1100)).toBe(2 * mb)
  })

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

  it('shows only sizes before the rate is known', () => {
    expect(uploadTransferDetails({ loadedBytes: mb, totalBytes: 44 * mb, bytesPerSecond: null })).toEqual([
      '1.0 of 44.0 MB'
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

  it('returns nothing without a transfer', () => {
    expect(uploadTransferDetails(null)).toEqual([])
  })
})

it('formats slow rates in kilobytes', () => {
  expect(formatTransferRate(300 * 1024)).toBe('300 KB/s')
})

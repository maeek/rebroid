import { describe, expect, it } from 'vitest'
import { fixedStreamSize, isStreamSize, phoneStreamSize, streamSizes } from './stream-size'

describe('the size of a container screen', () => {
  it('reads every fixed size, and none for the one that follows the page', () => {
    expect(streamSizes.map(fixedStreamSize)).toEqual([
      null,
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
      { width: 2560, height: 1440 },
      { width: 1024, height: 768 },
      { width: 720, height: 1280 },
      { width: 1080, height: 1920 }
    ])
  })

  it('takes only sizes it offers from what a browser stored', () => {
    expect(isStreamSize('1920x1080')).toBe(true)
    expect(isStreamSize('1x1')).toBe(false)
    expect(isStreamSize(null)).toBe(false)
  })

  it.each([
    [
      { width: 390, height: 740 },
      { width: 720, height: 1366 }
    ],
    [
      { width: 844, height: 390 },
      { width: 1558, height: 720 }
    ]
  ])('gives a phone of %o its own shape with room for a desktop', (frame, size) => {
    expect(phoneStreamSize(frame)).toEqual(size)
  })

  it.each([
    { width: 1024, height: 768 },
    { width: 0, height: 0 }
  ])('leaves %o to the page', frame => {
    expect(phoneStreamSize(frame)).toBeNull()
  })
})

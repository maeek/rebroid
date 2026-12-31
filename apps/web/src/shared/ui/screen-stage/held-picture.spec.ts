import { beforeEach, describe, expect, it, vi } from 'vitest'
import { holdPicture, showsPicture } from './held-picture'

const side = 16
/** The brightness of each pixel of the small copy. */
let brightness: (row: number) => number = () => 0

const box = (left: number, top: number, width: number, height: number) => new DOMRect(left, top, width, height)

const canvas = (width: number, height: number, place = box(0, 0, width, height)) => {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(place)
  return element
}

const stage = () => {
  const element = document.createElement('div')
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(box(100, 50, 1000, 500))
  return element
}

beforeEach(() => {
  brightness = () => 200
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => undefined,
    getImageData: () => ({
      data: Uint8ClampedArray.from({ length: side * side * 4 }, (_, at) => brightness(Math.floor(at / 4 / side)))
    })
  } as never)
})

describe('showsPicture', () => {
  it('takes a black screen, and a nearly black one, for none', () => {
    brightness = () => 9
    expect(showsPicture(canvas(1280, 800))).toBe(false)
  })
})

describe('holdPicture', () => {
  it('makes a large picture smaller', () => {
    const picture = holdPicture(canvas(2560, 1440), stage())
    expect([picture?.image.width, picture?.image.height]).toEqual([1280, 720])
  })
})

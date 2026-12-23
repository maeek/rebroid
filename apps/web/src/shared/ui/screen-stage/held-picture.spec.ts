import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findsPicture, holdFramePicture, holdPicture, showsPicture } from './held-picture'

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

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('showsPicture', () => {
  it('takes a black screen, and a nearly black one, for none', () => {
    brightness = () => 9
    expect(showsPicture(canvas(1280, 800))).toBe(false)
  })

  it("does not take QEMU's line in the middle for a picture", () => {
    brightness = row => (row === 7 || row === 8 ? 90 : 0)
    expect(showsPicture(canvas(640, 480))).toBe(false)
    expect(showsPicture(canvas(1280, 800))).toBe(true)
  })

  it('takes a screen without a size for none', () => {
    expect(showsPicture(canvas(0, 0))).toBe(false)
  })
})

describe('findsPicture', () => {
  it('reads a small copy the browser made', async () => {
    const close = vi.fn()
    const copy = vi.fn().mockResolvedValue({ close })
    vi.stubGlobal('createImageBitmap', copy)
    const source = canvas(1280, 800)
    expect(await findsPicture(source, document.createElement('canvas'))).toBe(true)
    expect(copy).toHaveBeenCalledWith(source, expect.objectContaining({ resizeWidth: side, resizeHeight: side }))
    expect(close).toHaveBeenCalled()
  })

  it('reads the screen itself in a browser that cannot make one', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new TypeError('unsupported')))
    expect(await findsPicture(canvas(1280, 800), document.createElement('canvas'))).toBe(true)
  })
})

describe('holdPicture', () => {
  it('keeps the picture and its place on the stage', () => {
    const picture = holdPicture(canvas(800, 400, box(300, 50, 600, 500)), stage())
    expect(picture?.rect).toEqual({ x: 0.2, y: 0, width: 0.6, height: 1 })
    expect(picture?.image.width).toBe(800)
  })

  it('makes a large picture smaller', () => {
    const picture = holdPicture(canvas(2560, 1440), stage())
    expect([picture?.image.width, picture?.image.height]).toEqual([1280, 720])
  })

  it('holds nothing of a black, a hidden or an unreadable screen', () => {
    expect(holdPicture(canvas(800, 400, box(0, 0, 0, 0)), stage())).toBeNull()
    expect(holdPicture(null, stage())).toBeNull()
    brightness = () => 0
    expect(holdPicture(canvas(800, 400), stage())).toBeNull()
    brightness = () => {
      throw new DOMException('tainted', 'SecurityError')
    }
    expect(holdPicture(canvas(800, 400), stage())).toBeNull()
  })
})

describe('holdFramePicture', () => {
  const frameWith = (...screens: HTMLCanvasElement[]) => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    frame.contentDocument?.body.append(...screens)
    return frame
  }

  it('takes the screen that is visible', () => {
    const frame = frameWith(canvas(540, 1080, box(0, 0, 0, 0)), canvas(400, 800))
    expect(holdFramePicture(frame, stage())?.image.width).toBe(400)
    frame.remove()
  })

  it('holds nothing of a frame of another origin', () => {
    const frame = document.createElement('iframe')
    vi.spyOn(frame, 'contentDocument', 'get').mockReturnValue(null)
    expect(holdFramePicture(frame, stage())).toBeNull()
    expect(holdFramePicture(undefined, stage())).toBeNull()
  })
})

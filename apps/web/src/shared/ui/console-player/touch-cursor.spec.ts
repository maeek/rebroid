// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { hideTouchCursorOutside } from './touch-cursor'

const screenOf = () => {
  const element = document.createElement('div')
  const canvas = document.createElement('canvas')
  const outside = document.createElement('button')
  element.append(canvas)
  document.body.append(element, outside)
  const left = vi.fn()
  canvas.addEventListener('mouseleave', left)
  return { element, canvas, outside, left }
}
const touch = (target: Element) => target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))

describe('the pointer of a touch screen', () => {
  afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  it('leaves with a touch beside the screen, and stays with one on it', () => {
    const { element, canvas, outside, left } = screenOf()
    hideTouchCursorOutside(element)
    touch(canvas)
    expect(left).not.toHaveBeenCalled()
    touch(outside)
    expect(left).toHaveBeenCalledOnce()
  })

  it('leaves when the screen no longer shows, as after going to another section', () => {
    let report: (entries: { isIntersecting: boolean }[]) => void = () => {}
    const disconnect = vi.fn()
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof report) {
          report = callback
        }
        observe = vi.fn()
        disconnect = disconnect
      }
    )
    const { element, outside, left } = screenOf()
    const stop = hideTouchCursorOutside(element)
    report([{ isIntersecting: true }])
    expect(left).not.toHaveBeenCalled()
    report([{ isIntersecting: false }])
    expect(left).toHaveBeenCalledOnce()

    stop()
    touch(outside)
    expect(left).toHaveBeenCalledOnce()
    expect(disconnect).toHaveBeenCalledOnce()
  })
})

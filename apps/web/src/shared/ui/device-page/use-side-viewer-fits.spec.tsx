import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sideViewerMinWidthRem, useSideViewerFits } from './use-side-viewer-fits'

let resize: (() => void) | undefined

class ResizeObserverStub {
  constructor(callback: () => void) {
    resize = callback
  }
  observe() {}
  disconnect() {}
}

const layoutOfWidth = (width: { value: number }) => {
  const element = document.createElement('div')
  element.getBoundingClientRect = () => ({ width: width.value }) as DOMRect
  return { current: element }
}

describe('useSideViewerFits', () => {
  beforeEach(() => vi.stubGlobal('ResizeObserver', ResizeObserverStub))
  afterEach(() => {
    vi.unstubAllGlobals()
    resize = undefined
  })

  it('keeps the viewer beside the content when the layout has room', () => {
    const { result } = renderHook(() => useSideViewerFits(layoutOfWidth({ value: sideViewerMinWidthRem * 16 })))
    expect(result.current).toBe(true)
  })

  it('stacks the viewer when the layout is narrower than the minimum, and follows resizes', () => {
    const width = { value: 464 }
    const { result } = renderHook(() => useSideViewerFits(layoutOfWidth(width)))
    expect(result.current).toBe(false)

    width.value = 992
    act(() => resize?.())
    expect(result.current).toBe(true)
  })
})

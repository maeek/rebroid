import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { rememberDeviceScreenRatio, resetDeviceScreenRatios, useDeviceScreenRatio } from './device-screen-ratio'

describe('device screen ratio', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetDeviceScreenRatios()
  })

  it('remembers a measured screen shape for the next visit', () => {
    const { result } = renderHook(() => useDeviceScreenRatio('tablet'))
    expect(result.current).toBeUndefined()
    act(() => rememberDeviceScreenRatio('tablet', 1920, 1080))
    expect(result.current).toBeCloseTo(1.778)
    resetDeviceScreenRatios()
    expect(renderHook(() => useDeviceScreenRatio('tablet')).result.current).toBeCloseTo(1.778)
  })

  it('prefers a reported display size and ignores implausible measurements', () => {
    act(() => rememberDeviceScreenRatio('phone', 1, 100))
    expect(renderHook(() => useDeviceScreenRatio('phone')).result.current).toBeUndefined()
    const { result } = renderHook(() => useDeviceScreenRatio('phone', { width: 1080, height: 2400 }))
    expect(result.current).toBeCloseTo(0.45)
  })
})

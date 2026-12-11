import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  externalViewerDisplayChoices,
  setExternalViewerDisplay,
  useExternalViewerDisplay
} from './external-viewer-display'

describe('external viewer display', () => {
  beforeEach(() => window.localStorage.clear())

  it('offers each device only the displays it reported', () => {
    expect(externalViewerDisplayChoices({})).toEqual(['phone'])
    expect(externalViewerDisplayChoices({ virtualDisplays: true })).toEqual(['phone', 'second'])
    expect(externalViewerDisplayChoices({ desktopMode: 'samsung-dex', virtualDisplays: true })).toEqual([
      'dex',
      'phone'
    ])
  })

  it('always opens the phone screen on devices without extra displays', () => {
    setExternalViewerDisplay('phone-1', 'second')
    const { result } = renderHook(() => useExternalViewerDisplay('phone-1', {}))
    expect(result.current).toEqual({ display: 'phone', choices: ['phone'] })
  })

  it('opens the phone screen by default and remembers a second display', () => {
    const { result } = renderHook(() => useExternalViewerDisplay('pixel', { virtualDisplays: true }))
    expect(result.current.display).toBe('phone')

    act(() => setExternalViewerDisplay('pixel', 'second'))
    expect(result.current.display).toBe('second')

    // A choice this device cannot open falls back to the phone screen.
    act(() => setExternalViewerDisplay('pixel', 'dex'))
    expect(result.current.display).toBe('phone')
  })

  it('waits for a choice on a DeX-capable device, then remembers it per device', () => {
    const dex = { desktopMode: 'samsung-dex', virtualDisplays: true } as const
    const { result } = renderHook(() => useExternalViewerDisplay('s25', dex))
    expect(result.current.display).toBeNull()

    act(() => setExternalViewerDisplay('s25', 'dex'))
    expect(result.current.display).toBe('dex')

    act(() => setExternalViewerDisplay('s25', 'phone'))
    expect(result.current.display).toBe('phone')

    act(() => setExternalViewerDisplay('s25', 'second'))
    expect(result.current.display).toBeNull()

    const view = renderHook(() => useExternalViewerDisplay('tablet', dex))
    expect(view.result.current.display).toBeNull()
  })
})

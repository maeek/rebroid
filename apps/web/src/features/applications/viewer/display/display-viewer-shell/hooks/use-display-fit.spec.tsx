import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { useBusyMachine } from '@/shared/model/workflows/busy-machines'
import { useDisplayFit } from './use-display-fit'
import type { DisplayViewerSurface } from '@/features/applications/viewer/display/display-viewer-surfaces'

vi.mock('@/shared/model/workflows/busy-machines', () => ({ useBusyMachine: vi.fn() }))

const surfaces = [
  { id: 'main', kind: 'main', resizable: true },
  { id: 'virtual', kind: 'virtual', resizable: true },
  { id: 'phone', kind: 'main', resizable: false }
] as DisplayViewerSurface[]

const enabled = (fits: ReturnType<typeof useDisplayFit>) =>
  Object.fromEntries([...fits].map(([id, fit]) => [id, fit.enabled]))

beforeEach(() => {
  window.localStorage.clear()
  vi.mocked(useBusyMachine).mockReturnValue(undefined)
})

it('keeps the size of each device until this browser fits it, and remembers that per device', () => {
  const { result } = renderHook(() => useDisplayFit('app-1', surfaces, true))
  const other = renderHook(() => useDisplayFit('app-2', surfaces, true))
  expect(enabled(result.current)).toEqual({ main: false, virtual: false })
  act(() => result.current.get('main')?.onToggle())
  expect(enabled(result.current)).toEqual({ main: true, virtual: true })
  expect(enabled(other.result.current)).toEqual({ main: false, virtual: false })
  act(() => result.current.get('main')?.onToggle())
  expect(enabled(result.current)).toEqual({ main: false, virtual: false })
})

it('offers nothing to someone who only watches', () => {
  const { result } = renderHook(() => useDisplayFit('app-1', surfaces, false))
  expect(result.current.size).toBe(0)
})

it('keeps the main display at its own size while a workflow uses the device', () => {
  const { result, rerender } = renderHook(() => useDisplayFit('app-1', surfaces, true))
  act(() => result.current.get('main')?.onToggle())
  vi.mocked(useBusyMachine).mockReturnValue({} as ReturnType<typeof useBusyMachine>)
  rerender()
  expect(enabled(result.current)).toEqual({ main: false, virtual: true })
  expect(result.current.get('main')?.held).toBe(true)
})

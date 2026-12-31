import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { previewApp } from '@/features/applications/detail/app-resource-preview-data'
import { useStartupFirstFrame } from './use-startup-first-frame'

const app = { ...previewApp, containerId: 'runtime', provisioningStartedAt: new Date('2026-11-13T00:00:00Z') }
beforeEach(() => sessionStorage.clear())

it('separates delayed viewer opening from viewer setup and keeps the first completed measurement', () => {
  const { result, unmount } = renderHook(() => useStartupFirstFrame(app))
  const requestAt = app.provisioningStartedAt.getTime() + 40_000
  const first = { connectAt: requestAt + 600, presentedAt: requestAt + 2_500 }
  act(() => result.current.recordFirstFrame(first, requestAt))
  act(() =>
    result.current.recordFirstFrame({ connectAt: requestAt + 5_000, presentedAt: requestAt + 6_000 }, requestAt)
  )
  expect(result.current.firstFrameAt).toBe(first.presentedAt)
  expect(result.current.viewerStartup).toEqual({ requestToConnectMs: 600, connectToFrameMs: 1_900 })
  unmount()
  const view = renderHook(() => useStartupFirstFrame(app))
  expect(view.result.current.viewerStartup).toEqual({ requestToConnectMs: 600, connectToFrameMs: 1_900 })
})

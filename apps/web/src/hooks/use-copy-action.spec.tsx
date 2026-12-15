import { renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useCopyAction } from './use-copy-action'
import { toast } from './use-toast'

vi.mock('./use-toast', () => ({ toast: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('copies the text and confirms it', async () => {
  const writeText = vi.fn(async () => undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const { result } = renderHook(() => useCopyAction({ success: 'Copied', failure: 'Could not copy' }))
  await result.current('text')
  expect(writeText).toHaveBeenCalledWith('text')
  expect(toast).toHaveBeenCalledWith({ title: 'Copied' })
})

it('reports a failed copy', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) } })
  const { result } = renderHook(() => useCopyAction({ success: 'Copied', failure: 'Could not copy' }))
  await result.current('text')
  expect(toast).toHaveBeenCalledWith({ title: 'Could not copy', variant: 'danger' })
})

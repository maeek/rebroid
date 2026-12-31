import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useCopyAction } from './use-copy-action'
import { toast } from './use-toast'

vi.mock('./use-toast', () => ({ toast: vi.fn() }))

it('reports a failed copy', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) } })
  const { result } = renderHook(() => useCopyAction({ success: 'Copied', failure: 'Could not copy' }))
  await result.current('text')
  expect(toast).toHaveBeenCalledWith({ title: 'Could not copy', variant: 'danger' })
})

import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ActionResultError } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { usePickerOptions } from './use-picker-options'

describe('usePickerOptions', () => {
  it('reads once per open with an inline reader and reads again on reopen', async () => {
    const read = vi.fn((_signal: AbortSignal) => Promise.resolve(['a', 'b']))
    const { result, rerender } = renderHook(
      ({ open }: { open: boolean }) => usePickerOptions(['letters'], open, signal => read(signal)),
      { initialProps: { open: false }, wrapper: QueryClientWrapper }
    )
    expect(read).not.toHaveBeenCalled()

    rerender({ open: true })
    await waitFor(() => expect(result.current.items).toEqual(['a', 'b']))
    rerender({ open: true })
    rerender({ open: true })
    expect(read).toHaveBeenCalledTimes(1)
    expect(result.current.loading).toBe(false)

    rerender({ open: false })
    rerender({ open: true })
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  })

  it('reports a failure, retries on request and drops items after an access failure', async () => {
    const read = vi
      .fn<() => Promise<string[]>>()
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce(['a'])
      .mockRejectedValueOnce(new ActionResultError({ code: 'forbidden', message: 'No access', requestId: 'request' }))
    const { result } = renderHook(() => usePickerOptions(['letters'], true, () => read()), {
      wrapper: QueryClientWrapper
    })
    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error))

    act(() => result.current.retry())
    await waitFor(() => expect(result.current.items).toEqual(['a']))
    expect(result.current.error).toBeUndefined()

    act(() => result.current.retry())
    await waitFor(() => expect(result.current.error).toBeInstanceOf(ActionResultError))
    expect(result.current.items).toBeUndefined()
  })
})

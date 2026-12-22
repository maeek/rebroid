import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { pagePath } from '@/shared/navigation/path'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { useWorkspaceResults } from './use-workspace-results'
import type { WorkspaceSearchCandidate, WorkspaceSearchResponse } from '@/shared/contracts/workspace-search'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))

const scanner: WorkspaceSearchCandidate = {
  area: 'Devices',
  id: 'dev-1',
  title: 'Packing station',
  detail: 'Ready',
  href: pagePath('/machines/android/[slug]', { slug: 'dev-1' }),
  fields: [['Package', 'scanner']]
}

describe('workspace refinements', () => {
  it('uses the pending prefix for rapid typing and finds field matches outside the displayed results', async () => {
    const source = Promise.withResolvers<WorkspaceSearchResponse>()
    vi.mocked(getBff).mockReturnValue(source.promise)
    const { result, rerender } = renderHook((term: string) => useWorkspaceResults(term, 'page'), {
      initialProps: 's',
      wrapper: QueryClientWrapper
    })
    rerender('sc')
    rerender('sca')
    expect(getBff).toHaveBeenCalledTimes(1)
    await act(async () => {
      source.resolve({ items: [], partial: false, refinement: [scanner] })
      await source.promise
    })
    await waitFor(() => expect(result.current.items[0]?.detail).toBe('Package · scanner'))
    rerender('SCANNER')
    expect(result.current.pending).toBe(false)
    expect(result.current.items[0]?.title).toBe('Packing station')
    expect(getBff).toHaveBeenCalledTimes(1)
  })

  it('asks the server for the latest term when a prefix is too large to refine', async () => {
    const source = Promise.withResolvers<WorkspaceSearchResponse>()
    vi.mocked(getBff)
      .mockReturnValueOnce(source.promise)
      .mockResolvedValue({ items: [scanner], partial: false })
    const { result, rerender } = renderHook((term: string) => useWorkspaceResults(term, 'page'), {
      initialProps: 's',
      wrapper: QueryClientWrapper
    })
    rerender('scanner')
    await act(async () => {
      source.resolve({ items: [], partial: false })
      await source.promise
    })
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(getBff).toHaveBeenCalledTimes(2)
    expect(getBff).toHaveBeenLastCalledWith('/api/bff/search?q=scanner&refine=1', expect.any(AbortSignal))
    expect(result.current.items).toEqual([scanner])
  })

  it('cancels unrelated searches and discards a late response after switching scope', async () => {
    const old = Promise.withResolvers<WorkspaceSearchResponse>()
    const fresh = Promise.withResolvers<WorkspaceSearchResponse>()
    vi.mocked(getBff).mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    const { result, rerender } = renderHook((context: string) => useWorkspaceResults('sc', context), {
      initialProps: 'before',
      wrapper: QueryClientWrapper
    })
    const signal = vi.mocked(getBff).mock.calls[0][1]
    rerender('after')
    expect(signal?.aborted).toBe(true)
    await act(async () => {
      fresh.resolve({ items: [], partial: false, refinement: [] })
      await fresh.promise
    })
    await act(async () => {
      old.resolve({ items: [scanner], partial: false })
      await old.promise
    })
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(result.current.items).toEqual([])
  })
})

describe('workspace refinement lifetime', () => {
  it('asks the server for the current term once a refinement is older than 15 seconds', async () => {
    vi.useFakeTimers()
    vi.mocked(getBff).mockResolvedValue({ items: [], partial: false, refinement: [scanner] })
    const { result, rerender } = renderHook((term: string) => useWorkspaceResults(term, 'page'), {
      initialProps: 's',
      wrapper: QueryClientWrapper
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
    rerender('sc')
    expect(result.current.items[0]?.title).toBe('Packing station')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })
    expect(getBff).toHaveBeenCalledTimes(2)
    expect(getBff).toHaveBeenLastCalledWith('/api/bff/search?q=sc&refine=1', expect.any(AbortSignal))
    vi.useRealTimers()
  })
})

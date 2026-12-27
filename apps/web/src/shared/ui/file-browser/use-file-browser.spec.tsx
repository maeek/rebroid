import type { PropsWithChildren } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useFileBrowser } from './use-file-browser'
import type { FileEntry, FileFolder, FileSource } from './file-source'

const mocks = vi.hoisted(() => ({ toast: vi.fn() }))

vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))

const start = '/data/media/0/Download'
const list = vi.fn<FileSource['list']>()
const source: FileSource = { queryKey: ['files', 'one'], start, roots: [{ path: '/data', label: 'App data' }], list }

const folder = (name: string, path: string): FileEntry => ({
  name,
  path,
  type: 'directory',
  sizeBytes: null,
  itemCount: null,
  modifiedAt: null
})

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(onResolve => {
    resolve = onResolve
  })
  return { promise, resolve }
}

describe('useFileBrowser', () => {
  let queryClient: QueryClient
  let wrapper: (props: PropsWithChildren) => React.ReactNode

  beforeEach(() => {
    list.mockReset()
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    wrapper = ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  })

  it('updates the path immediately and ignores an obsolete folder response', async () => {
    const rootRequest = deferred<FileFolder>()
    const picturesRequest = deferred<FileFolder>()
    let rootSignal: AbortSignal | undefined
    list.mockImplementation((path, signal) => {
      if (path === '/data/Pictures') return picturesRequest.promise
      rootSignal = signal
      return rootRequest.promise
    })
    const { result } = renderHook(() => useFileBrowser(source), { wrapper })
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1))
    expect(result.current.currentPath).toBe(start)
    expect(list.mock.calls[0][0]).toBe(start)

    act(() => {
      result.current.setSearchQuery('photo')
      result.current.navigateTo('/data/Pictures')
    })
    expect(result.current.currentPath).toBe('/data/Pictures')
    expect(result.current.searchQuery).toBe('')
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    expect(rootSignal?.aborted).toBe(true)

    act(() => picturesRequest.resolve({ entries: [folder('Screenshots', '/data/Pictures/Screenshots')] }))
    await waitFor(() => expect(result.current.files.map(entry => entry.name)).toEqual(['Screenshots']))
    act(() => rootRequest.resolve({ entries: [folder('Documents', '/data/Documents')] }))
    expect(result.current.currentPath).toBe('/data/Pictures')
    expect(result.current.files.map(entry => entry.name)).toEqual(['Screenshots'])
  })

  it('renders an exact-path cache immediately on back navigation and prefetches tree intent', async () => {
    list.mockImplementation(async path => {
      if (path === '/data/Documents') return { entries: [folder('Reports', '/data/Documents/Reports')] }
      if (path === '/data/Pictures') return { entries: [folder('Screenshots', '/data/Pictures/Screenshots')] }
      return { entries: [folder('Documents', '/data/Documents')] }
    })
    const { result } = renderHook(() => useFileBrowser(source), { wrapper })
    await waitFor(() => expect(result.current.files.map(entry => entry.name)).toEqual(['Documents']))

    act(() => result.current.navigateTo('/data/Documents'))
    await waitFor(() => expect(result.current.files.map(entry => entry.name)).toEqual(['Reports']))
    act(() => result.current.navigateTo(start))
    expect(result.current.files.map(entry => entry.name)).toEqual(['Documents'])

    await act(async () => result.current.prefetchPath('/data/Pictures'))
    expect(queryClient.getQueryData(['files', 'one', '/data/Pictures'])).toEqual({
      entries: [folder('Screenshots', '/data/Pictures/Screenshots')]
    })
  })

  it('clears the selection when the folder changes', async () => {
    list.mockResolvedValue({ entries: [folder('Documents', '/data/Documents')] })
    const { result } = renderHook(() => useFileBrowser(source), { wrapper })
    await waitFor(() => expect(result.current.files.map(entry => entry.name)).toEqual(['Documents']))

    act(() => result.current.setSelectedPaths(new Set(['/data/Documents'])))
    expect([...result.current.selectedPaths]).toEqual(['/data/Documents'])
    act(() => result.current.navigateTo('/data/Pictures'))
    expect(result.current.selectedPaths.size).toBe(0)
    // The same path listed in the new folder does not come back selected.
    await waitFor(() => expect(result.current.files.map(entry => entry.name)).toEqual(['Documents']))
    expect(result.current.selectedPaths.size).toBe(0)
  })
  it('keeps the topmost folder that an answer names while the next folder loads', async () => {
    const root = { path: 'Downloads', label: 'Downloads' }
    list.mockResolvedValueOnce({ entries: [], root })
    const { result } = renderHook(() => useFileBrowser(source), { wrapper })
    expect(result.current.roots).toBe(source.roots)
    await waitFor(() => expect(result.current.roots).toEqual([root]))
    list.mockReturnValueOnce(new Promise(() => undefined))
    act(() => result.current.navigateTo('Downloads/a'))
    expect(result.current.hasLoadedFiles).toBe(false)
    expect(result.current.roots).toEqual([root])
  })

  it('does nothing that the source does not offer', async () => {
    list.mockResolvedValue({ entries: [folder('a', '/data/a')] })
    const { result } = renderHook(() => useFileBrowser(source), { wrapper })
    await waitFor(() => expect(result.current.hasLoadedFiles).toBe(true))
    const [entry] = result.current.files
    expect(await result.current.createDirectory('b')).toBe(false)
    expect(await result.current.renameFile(entry, 'b')).toBeNull()
    expect(await result.current.deleteFile(entry)).toBe(false)
    expect(await result.current.deleteFiles([entry])).toEqual(new Set())
    expect(mocks.toast).not.toHaveBeenCalled()
  })
})

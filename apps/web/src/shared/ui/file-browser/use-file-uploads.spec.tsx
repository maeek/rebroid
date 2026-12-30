import type { PropsWithChildren } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { ActionResultError } from '@/shared/actions/action-result'
import { useFileUploads } from './use-file-uploads'
import type { FileFolder, FileSource, FileUploads, UploadedFile } from './file-source'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const send = vi.fn<FileUploads['send']>()
const source: FileSource = {
  queryKey: ['files', 'one'],
  start: '/data',
  roots: [],
  list: vi.fn(),
  uploads: {
    parallel: 2,
    send,
    isTaken: error => error instanceof ActionResultError && error.failure.code === 'runtime_file_exists'
  }
}

const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, reject, resolve }
}

const uploadedFile = (name: string, path = '/data/Documents'): UploadedFile => ({
  name,
  entry: {
    name,
    path: `${path}/${name}`,
    type: 'file',
    sizeBytes: 1,
    itemCount: null,
    modifiedAt: '2026-07-22T00:00:00.000Z'
  }
})

describe('useFileUploads', () => {
  let queryClient: QueryClient
  let wrapper: (props: PropsWithChildren) => React.ReactNode

  beforeEach(() => {
    send.mockReset()
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    wrapper = ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  })

  it('captures the destination and runs no more than two uploads concurrently', async () => {
    const first = deferred<UploadedFile>()
    const second = deferred<UploadedFile>()
    const third = deferred<UploadedFile>()
    send.mockImplementationOnce(() => first.promise)
    send.mockImplementationOnce(() => second.promise)
    send.mockImplementationOnce(() => third.promise)
    const { result } = renderHook(() => useFileUploads(source), { wrapper })

    act(() => {
      result.current.addFiles(
        [new File(['a'], 'a.txt'), new File(['b'], 'b.txt'), new File(['c'], 'c.txt')],
        '/data/Documents'
      )
    })

    await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    expect(send.mock.calls[0]?.[0]).toMatchObject({ folder: '/data/Documents' })
    expect(send.mock.calls[1]?.[0]).toMatchObject({ folder: '/data/Documents' })

    act(() => first.resolve(uploadedFile('a.txt')))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(3))
    expect(send.mock.calls[2]?.[0]).toMatchObject({ folder: '/data/Documents' })

    act(() => {
      second.resolve(uploadedFile('b.txt'))
      third.resolve(uploadedFile('c.txt'))
    })
  })

  it('offers a normal retry for runtime conflicts without a replaceable file', async () => {
    send.mockRejectedValueOnce(
      new ActionResultError({ message: 'Runtime changed.', code: 'conflict', status: 409, requestId: 'fixture' })
    )
    const { result } = renderHook(() => useFileUploads(source), { wrapper })
    act(() => result.current.addFiles([new File(['x'], 'new.txt')], '/data'))
    await waitFor(() => expect(result.current.items[0]?.status).toBe('failed'))
  })

  it('supports cancel and an explicit Replace retry after a conflict', async () => {
    const pending = deferred<UploadedFile>()
    send.mockImplementationOnce(() => pending.promise)
    send.mockRejectedValueOnce(
      new ActionResultError({
        message: 'File already exists.',
        code: 'runtime_file_exists',
        status: 409,
        requestId: 'example'
      })
    )
    send.mockResolvedValueOnce(uploadedFile('existing.txt'))
    const { result } = renderHook(() => useFileUploads(source), { wrapper })

    act(() => result.current.addFiles([new File(['x'], 'cancel.txt')], '/data'))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    const cancelItem = result.current.items[0]
    if (!cancelItem) throw new Error('Expected a queued upload.')
    const cancelId = cancelItem.id
    act(() => result.current.cancel(cancelId))
    const uploadOptions: unknown = send.mock.calls[0]?.[0]
    if (
      !uploadOptions ||
      typeof uploadOptions !== 'object' ||
      !('signal' in uploadOptions) ||
      !(uploadOptions.signal instanceof AbortSignal)
    ) {
      throw new Error('Expected upload options with an abort signal.')
    }
    expect(uploadOptions.signal.aborted).toBe(true)
    pending.reject(new DOMException('Upload canceled.', 'AbortError'))
    await waitFor(() => expect(result.current.items).toEqual([]))

    act(() => result.current.addFiles([new File(['x'], 'existing.txt')], '/data'))
    await waitFor(() => expect(result.current.items[0]?.status).toBe('conflict'))
    const conflictItem = result.current.items[0]
    if (!conflictItem) throw new Error('Expected a conflicting upload.')
    const conflictId = conflictItem.id
    act(() => result.current.retry(conflictId, true))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(3))
    expect(send.mock.calls[2]?.[0]).toMatchObject({ overwrite: true, folder: '/data' })
  })

  it('shows a sent file at once, and reads the folder again where the source knows only its name', async () => {
    const key = ['files', 'one', '/data']
    queryClient.setQueryData<FileFolder>(key, { entries: [], truncated: true })
    send.mockResolvedValueOnce(uploadedFile('a.txt', '/data'))
    const { result } = renderHook(() => useFileUploads(source), { wrapper })
    act(() => result.current.addFiles([new File(['x'], 'a.txt')], '/data'))
    await waitFor(() => expect(toast).toHaveBeenCalledOnce())
    expect(queryClient.getQueryData(key)).toEqual({ entries: [uploadedFile('a.txt', '/data').entry], truncated: true })
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false)

    send.mockResolvedValueOnce({ name: 'a (1).txt' })
    act(() => result.current.addFiles([new File(['x'], 'a.txt')], '/data'))
    await waitFor(() =>
      expect(toast).toHaveBeenLastCalledWith(
        expect.objectContaining({ title: '1 file uploaded', description: 'a.txt is saved as a (1).txt' })
      )
    )
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
  })

  it('says once how many files arrived and keeps only those that still need a person', async () => {
    send.mockResolvedValueOnce(uploadedFile('a.txt')).mockResolvedValueOnce(uploadedFile('b.txt'))
    send.mockRejectedValueOnce(new Error('offline'))
    const { result } = renderHook(() => useFileUploads(source), { wrapper })
    act(() =>
      result.current.addFiles(
        ['a.txt', 'b.txt', 'c.txt'].map(name => new File(['x'], name)),
        '/data/Documents'
      )
    )
    await waitFor(() => expect(result.current.items).toMatchObject([{ status: 'failed', file: { name: 'c.txt' } }]))
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: '2 files uploaded', variant: 'success' })
    )
  })

  it('says what failed in the words of the source, one file at a time where it takes no more', async () => {
    send.mockRejectedValue(new Error('forbidden'))
    const words = { ...source, uploads: { parallel: 1, send }, failureText: () => 'The container takes no files.' }
    const { result } = renderHook(() => useFileUploads(words), { wrapper })
    act(() => result.current.addFiles([new File(['x'], 'a'), new File(['x'], 'b')], '/data'))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(result.current.items.map(({ status }) => status)).toEqual(['failed', 'failed']))
    expect(result.current.items[0]?.error).toBe('The container takes no files.')
  })
})

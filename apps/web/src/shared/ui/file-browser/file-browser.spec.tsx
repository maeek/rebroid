import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { FileBrowser } from './file-browser'
import type { FileEntry, FileSource } from './file-source'

const entry = (name: string, type: FileEntry['type'] = 'file'): FileEntry => ({
  name,
  path: `/data/${name}`,
  type,
  sizeBytes: type === 'file' ? 1024 : null,
  itemCount: null,
  modifiedAt: null
})
const list = vi.fn<FileSource['list']>()
const listing: FileSource = {
  queryKey: ['files', 'one'],
  start: '/data',
  roots: [{ path: '/data', label: 'Data' }],
  list
}

const browser = (source: FileSource) => (
  <TooltipProvider>
    <FileBrowser source={source} />
  </TooltipProvider>
)

beforeEach(() => {
  list.mockReset()
  list.mockResolvedValue({ entries: [entry('a.txt'), entry('folder', 'directory')] })
})

it('only lists where the source offers nothing else', async () => {
  render(browser(listing), { wrapper: QueryClientWrapper })
  fireEvent.click(await screen.findByRole('button', { name: 'a.txt' }))
  const details = within(await screen.findByRole('dialog', { name: 'File details' }))
  for (const name of ['Download', 'Rename', 'Delete']) expect(details.queryByRole('button', { name })).toBeNull()
  for (const name of [/^Download/, /^Rename/, /^Delete/, 'New folder', 'Upload files'])
    expect(screen.queryByRole('button', { name })).toBeNull()
  expect(screen.queryByRole('checkbox')).toBeNull()
})

it('offers what the source can do, and does it to the entry', async () => {
  const download = vi.fn()
  const remove = vi.fn<NonNullable<FileSource['remove']>>().mockResolvedValue(undefined)
  render(browser({ ...listing, download, remove, createFolder: vi.fn(), rename: vi.fn() }), {
    wrapper: QueryClientWrapper
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Download a.txt' }))
  await waitFor(() => expect(download).toHaveBeenCalledWith(entry('a.txt')))
  expect(screen.getByRole('button', { name: 'New folder' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Upload files' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'a.txt' }))
  const details = within(await screen.findByRole('dialog', { name: 'File details' }))
  expect(details.getByRole('button', { name: 'Rename' })).toBeEnabled()
  fireEvent.click(details.getByRole('button', { name: 'Delete' }))
  const question = within(await screen.findByRole('dialog', { name: 'Delete file?' }))
  expect(remove).not.toHaveBeenCalled()
  fireEvent.click(question.getByRole('button', { name: 'Delete permanently' }))
  await waitFor(() => expect(remove).toHaveBeenCalledWith(entry('a.txt')))
})

it('starts over in the first folder of another source', async () => {
  const { rerender } = render(browser(listing), { wrapper: QueryClientWrapper })
  fireEvent.click(await screen.findByRole('button', { name: 'folder' }))
  await waitFor(() => expect(list).toHaveBeenLastCalledWith('/data/folder', expect.any(AbortSignal)))
  rerender(browser({ ...listing, queryKey: ['files', 'two'] }))
  await waitFor(() => expect(list).toHaveBeenLastCalledWith('/data', expect.any(AbortSignal)))
  expect(list).toHaveBeenCalledTimes(3)
})

it('confirms a refresh once the folder is read again, also when nothing changed', async () => {
  render(browser(listing), { wrapper: QueryClientWrapper })
  await screen.findByRole('button', { name: 'a.txt' })
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  expect(await screen.findByRole('button', { name: 'Updated' })).toBeVisible()
  expect(list).toHaveBeenCalledTimes(2)
})

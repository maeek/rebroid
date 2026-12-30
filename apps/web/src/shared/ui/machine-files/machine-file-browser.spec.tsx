import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast } from '@/hooks/use-toast'
import { ActionResultError } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { MachineFileBrowser } from './machine-file-browser'
import { MachineFilesLoading } from './machine-files-loading'
import type { MachineFileSource } from './machine-file-source'
import type { MachineFiles } from '@rebroid/core/contracts/machine-files'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const list = vi.fn<MachineFileSource['list']>()
const upload = vi.fn<NonNullable<MachineFileSource['upload']>>()
const source: MachineFileSource = {
  queryKey: ['files'],
  start: 'Downloads',
  list,
  downloadHref: path => `/content?${new URLSearchParams({ path })}`,
  upload,
  maxUploadBytes: 4
}
const entry = (name: string, kind: 'file' | 'folder' = 'file', bytes: number | null = 1536) => ({
  name,
  kind,
  bytes: kind === 'folder' ? null : bytes,
  modifiedAt: null
})
let folders: Record<string, MachineFiles>

const show = (changes: Partial<MachineFileSource> = {}) =>
  render(
    <TooltipProvider>
      <MachineFileBrowser source={{ ...source, ...changes }} />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
const pathBar = () => within(screen.getByRole('navigation', { name: 'Current folder' }))
const drop = (...files: File[]) =>
  fireEvent.drop(screen.getByRole('navigation', { name: 'Current folder' }), {
    dataTransfer: { types: ['Files'], files }
  })
const names = () => screen.getAllByRole('row').flatMap(row => within(row).queryAllByRole('button').slice(0, 1))

beforeEach(() => {
  vi.clearAllMocks()
  folders = {
    '': {
      entries: [entry('.bashrc'), entry('.config', 'folder'), entry('Downloads', 'folder'), entry('notes.txt')],
      truncated: false
    },
    Downloads: { entries: [entry('q&a #1.pdf'), entry('pipe', 'file', null)], truncated: false }
  }
  list.mockImplementation(async path => folders[path]!)
  upload.mockImplementation(async (_folder, file) => ({ name: file.name }))
})

afterEach(() => vi.restoreAllMocks())

it('opens its first folder and leads up to the home folder, with hidden names last', async () => {
  show()
  expect(pathBar().queryByRole('button')).toBeNull()
  expect(await screen.findByRole('button', { name: 'q&a #1.pdf' })).toBeVisible()
  expect(screen.getByText('1.5 KB')).toBeInTheDocument()
  fireEvent.click(pathBar().getByRole('button', { name: 'Home folder' }))
  await screen.findByRole('button', { name: 'notes.txt' })
  expect(names().map(button => button.getAttribute('aria-label'))).toEqual(
    expect.arrayContaining(['Downloads', '.config', 'notes.txt', '.bashrc'])
  )
  const position = (name: string) => names().findIndex(button => button.getAttribute('aria-label') === name)
  expect(position('Downloads')).toBeLessThan(position('.config'))
  expect(position('.config')).toBeLessThan(position('notes.txt'))
  expect(position('notes.txt')).toBeLessThan(position('.bashrc'))
  fireEvent.click(screen.getByRole('button', { name: 'Downloads' }))
  expect(await screen.findByRole('button', { name: 'q&a #1.pdf' })).toBeVisible()
  expect(list.mock.calls.map(([path]) => path)).toEqual(['Downloads', ''])
})

it('never leads above the folder that the machine names as the topmost one', async () => {
  folders.Downloads!.root = 'Downloads'
  show()
  await screen.findByRole('button', { name: 'q&a #1.pdf' })
  expect(pathBar().getByText('Downloads')).toBeVisible()
  expect(pathBar().queryByRole('button')).toBeNull()
})

it('saves a file from the row and from its details, and offers no change to it', async () => {
  const saved: [string, string][] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push([this.getAttribute('href') ?? '', this.download])
  })
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Download q&a #1.pdf' }))
  fireEvent.click(screen.getByRole('button', { name: 'q&a #1.pdf' }))
  const details = within(await screen.findByRole('dialog', { name: 'File details' }))
  fireEvent.click(details.getByRole('button', { name: 'Download' }))
  const file = ['/content?path=Downloads%2Fq%26a+%231.pdf', 'q&a #1.pdf']
  await waitFor(() => expect(saved).toEqual([file, file]))
  for (const name of ['Rename', 'Delete']) expect(details.queryByRole('button', { name })).toBeNull()
  expect(screen.queryByRole('button', { name: 'New folder' })).toBeNull()
  expect(screen.queryByRole('checkbox')).toBeNull()
})

it('sends files to the open folder one after another, and reads it again', async () => {
  const [first, second] = [Promise.withResolvers<{ name: string }>(), Promise.withResolvers<{ name: string }>()]
  upload.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  show()
  await screen.findByRole('button', { name: 'q&a #1.pdf' })
  const [one, two] = [new File(['1'], 'one.txt'), new File(['2'], 'two.txt')]
  drop(one, two)
  await waitFor(() => expect(upload).toHaveBeenCalledWith('Downloads', one, expect.anything()))
  expect(upload).toHaveBeenCalledOnce()
  expect(screen.getByText('Queued')).toBeInTheDocument()
  folders.Downloads!.entries.push(entry('one (1).txt'))
  first.resolve({ name: 'one (1).txt' })
  expect(await screen.findByText('Saved as one (1).txt')).toBeInTheDocument()
  await waitFor(() => expect(upload).toHaveBeenLastCalledWith('Downloads', two, expect.anything()))
  expect(await screen.findByRole('button', { name: 'one (1).txt' })).toBeVisible()
  expect(toast).not.toHaveBeenCalled()
  second.resolve({ name: 'two.txt' })
  await waitFor(() =>
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: '2 files uploaded', description: 'one.txt is saved as one (1).txt' })
    )
  )
  expect(screen.queryByText('Saved as one (1).txt')).toBeNull()
})

it('sends no file over the limit of the machine, and goes on with the next', async () => {
  show({ maxUploadBytes: 1024 ** 2 })
  await screen.findByRole('button', { name: 'q&a #1.pdf' })
  const large = new File([], 'disk.img')
  Object.defineProperty(large, 'size', { value: 1024 ** 2 + 1 })
  drop(large, new File(['a'], 'a.txt'))
  expect(await screen.findByText('File upload exceeds the 1 MB limit.')).toBeInTheDocument()
  await waitFor(() => expect(upload).toHaveBeenCalledOnce())
  expect(upload.mock.calls[0]![1].name).toBe('a.txt')
})

it('takes no files where the machine takes none', async () => {
  show({ upload: undefined })
  await screen.findByRole('button', { name: 'q&a #1.pdf' })
  expect(screen.queryByRole('button', { name: 'Upload files' })).toBeNull()
  drop(new File(['a'], 'a.txt'))
  expect(screen.queryByText('a.txt')).toBeNull()
  folders.Downloads = { entries: [], truncated: false }
  fireEvent.click(screen.getByRole('button', { name: /Refresh/ }))
  expect(await screen.findByText('This folder is empty')).toBeInTheDocument()
  expect(screen.queryByText(/Upload or drop files/)).toBeNull()
})

it('says when a folder holds more, and why one cannot be opened', async () => {
  folders.Downloads!.truncated = true
  show()
  expect(await screen.findByText('Only the first 2 entries are shown.')).toBeInTheDocument()
  list.mockRejectedValue(
    new ActionResultError({ message: 'Only the Downloads folder can be opened.', code: 'forbidden', requestId: 'r-1' })
  )
  fireEvent.click(pathBar().getByRole('button', { name: 'Home folder' }))
  expect(
    await screen.findByText(/Only the Downloads folder can be opened\./, undefined, { timeout: 5_000 })
  ).toBeVisible()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
})

it('loads in the shape that it will have', () => {
  render(
    <TooltipProvider>
      <MachineFilesLoading start='Downloads' />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
  expect(pathBar().getByText('Downloads')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Upload files' })).toBeDisabled()
})

import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { MachineFilesPanel, type MachineFileSource } from './machine-files-panel'
import type { MachineFiles } from '@rebroid/core/contracts/machine-files'

const list = vi.fn<MachineFileSource['list']>()
const source: MachineFileSource = {
  root: 'Downloads',
  queryKey: ['files'],
  list,
  downloadHref: path => `/files?${new URLSearchParams({ path })}`
}
const folders: Record<string, MachineFiles> = {
  '': {
    entries: [
      { name: 'reports', kind: 'folder', bytes: null, modifiedAt: null },
      { name: 'a.txt', kind: 'file', bytes: 1536, modifiedAt: null }
    ],
    truncated: false
  },
  reports: { entries: [{ name: 'q&a #1.pdf', kind: 'file', bytes: 0, modifiedAt: null }], truncated: true }
}
const show = (props: Partial<React.ComponentProps<typeof MachineFilesPanel>> = {}) =>
  render(
    <TooltipProvider>
      <MachineFilesPanel
        source={source}
        revision={0}
        uploading={0}
        onUpload={null}
        {...props}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )

beforeEach(() => {
  list.mockReset()
  list.mockImplementation(async path => folders[path]!)
})

it('opens folders, links files to be saved and goes back up', async () => {
  show()
  expect(await screen.findByRole('link', { name: 'Download a.txt' })).toHaveAttribute('href', '/files?path=a.txt')
  expect(screen.queryByRole('button', { name: 'Parent folder' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Open folder reports' }))
  expect(await screen.findByRole('link', { name: 'Download q&a #1.pdf' })).toHaveAttribute(
    'href',
    '/files?path=reports%2Fq%26a+%231.pdf'
  )
  expect(screen.getByText('Only the first 1 entries are shown.')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Parent folder' }))
  expect(await screen.findByRole('link', { name: 'Download a.txt' })).toBeInTheDocument()
})

it('never shows one folder while it reads another', async () => {
  show()
  await screen.findByRole('link', { name: 'Download a.txt' })
  list.mockReturnValue(new Promise(() => {}))
  fireEvent.click(screen.getByRole('button', { name: 'Open folder reports' }))
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.getByRole('status', { name: 'Loading files' })).toBeInTheDocument()
})

it('says that a folder is empty, or why it cannot be read, and tries again', async () => {
  list.mockRejectedValueOnce(new Error('No answer'))
  list.mockResolvedValue({ entries: [], truncated: false })
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('This folder is empty.')).toBeInTheDocument()
})

it('offers an upload only where the machine takes files', async () => {
  const onUpload = vi.fn()
  const { rerender } = show({ onUpload })
  fireEvent.click(screen.getByRole('button', { name: 'Upload' }))
  expect(onUpload).toHaveBeenCalledOnce()
  rerender(
    <TooltipProvider>
      <MachineFilesPanel
        source={source}
        revision={0}
        uploading={0}
        onUpload={null}
      />
    </TooltipProvider>
  )
  expect(screen.queryByRole('button', { name: 'Upload' })).toBeNull()
})

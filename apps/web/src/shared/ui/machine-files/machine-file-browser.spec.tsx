import { render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { MachineFilesLoading } from './machine-files-loading'
import type { MachineFileSource } from './machine-file-source'
import type { MachineFiles } from '@rebroid/core/contracts/machine-files'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const list = vi.fn<MachineFileSource['list']>()
const upload = vi.fn<NonNullable<MachineFileSource['upload']>>()
const entry = (name: string, kind: 'file' | 'folder' = 'file', bytes: number | null = 1536) => ({
  name,
  kind,
  bytes: kind === 'folder' ? null : bytes,
  modifiedAt: null
})
let folders: Record<string, MachineFiles>

const pathBar = () => within(screen.getByRole('navigation', { name: 'Current folder' }))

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

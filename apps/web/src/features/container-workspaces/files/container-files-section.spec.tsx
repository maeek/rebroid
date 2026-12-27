import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import { uploadFormDataWithProgress } from '@/lib/http/upload-form-data-with-progress'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewWorkspace } from '../preview-data'
import { ContainerFilesSection } from './container-files-section'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/lib/http/upload-form-data-with-progress', () => ({ uploadFormDataWithProgress: vi.fn() }))

const show = (changes: Partial<ContainerWorkspace> = {}, canControl = true) =>
  render(
    <TooltipProvider>
      <ContainerFilesSection
        workspace={{ ...previewWorkspace, ...changes }}
        canControl={canControl}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBff).mockResolvedValue({
    entries: [{ name: 'may.pdf', kind: 'file', bytes: 1, modifiedAt: null }],
    truncated: false
  })
  vi.mocked(uploadFormDataWithProgress).mockResolvedValue(actionOk({ name: 'a.txt' }))
})

it('opens Downloads of a running container', async () => {
  show()
  expect(await screen.findByRole('button', { name: 'may.pdf' })).toBeVisible()
  expect(getBff).toHaveBeenCalledWith(
    `/api/bff/container-workspaces/${previewWorkspace.id}/files?path=Downloads`,
    expect.any(AbortSignal)
  )
  expect(screen.getByRole('button', { name: 'Upload files' })).toBeEnabled()
})

it.each([
  ['The container is not running', { state: 'stopped' }],
  ['The container is not running', { state: 'removing' }],
  ['The container is starting', { state: 'starting' }],
  ['The container engine is not responding', { state: 'unknown' }],
  ['Files are turned off', { files: { uploads: false, downloads: false } }]
] as const)('asks for nothing and says: %s', (title, changes) => {
  show(changes)
  expect(screen.getByText(title)).toBeVisible()
  expect(getBff).not.toHaveBeenCalled()
})

it('is closed to an account that cannot control the container', () => {
  show({}, false)
  expect(screen.getByText('You cannot open these files')).toBeVisible()
  expect(getBff).not.toHaveBeenCalled()
})

it('says that the container takes no files, and shows those it has', async () => {
  show({ files: { uploads: false, downloads: true } })
  expect(await screen.findByRole('button', { name: 'may.pdf' })).toBeVisible()
  expect(screen.getByText(/but not send files to it/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Upload files' })).toBeNull()
})

it('only sends files where the container gives none', async () => {
  show({ files: { uploads: true, downloads: false } })
  expect(screen.getByText(/replace files with the same name/)).toBeVisible()
  fireEvent.change(screen.getByLabelText('Upload files', { selector: 'input' }), {
    target: { files: [new File(['x'], 'a.txt')] }
  })
  expect(await screen.findByText('Complete')).toBeInTheDocument()
  await waitFor(() =>
    expect(uploadFormDataWithProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        url: `/api/bff/container-workspaces/${previewWorkspace.id}/files/upload?path=Downloads&name=a.txt`
      })
    )
  )
  expect(getBff).not.toHaveBeenCalled()
})

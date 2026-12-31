import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { getBff } from '@/lib/http/bff'
import { fullPermissions } from '@/shared/permissions/permissions'
import { applicationPreview } from '@/shared/testing/application-preview'
import { DownloadsToolsSection } from './downloads-tools-section'
import { uploadDownloadFileWithProgress } from './upload-download-file'

vi.mock('./upload-download-file', () => ({ uploadDownloadFileWithProgress: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/runtime/file-actions', () => ({
  createApplicationRuntimeDirectoryAction: vi.fn(),
  deleteApplicationRuntimeFileAction: vi.fn(),
  deleteApplicationRuntimeFilesAction: vi.fn(),
  renameApplicationRuntimeFileAction: vi.fn()
}))

it('drops queued uploads and aborts active transfers on a device change', async () => {
  const app = { ...mapAndroidApplicationToAppDefinition(applicationPreview), status: 'running' as const }
  vi.mocked(getBff).mockResolvedValue([])
  const pending = Promise.withResolvers<never>()
  const upload = vi.mocked(uploadDownloadFileWithProgress).mockReturnValue(pending.promise)
  const client = new QueryClient()
  const section = (id: string) => (
    <QueryClientProvider client={client}>
      <DownloadsToolsSection
        app={{ ...app, id }}
        permissions={fullPermissions}
      />
    </QueryClientProvider>
  )
  const view = render(section('first-device'))
  fireEvent.drop(screen.getByRole('button', { name: 'Upload files' }), {
    dataTransfer: { types: ['Files'], files: ['a', 'b', 'c'].map(name => new File([''], name)) }
  })
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(2))
  view.rerender(section('second-device'))
  try {
    expect(upload.mock.calls.every(([request]) => request.signal?.aborted)).toBe(true)
  } finally {
    pending.reject(new DOMException('Canceled', 'AbortError'))
  }
  expect(upload.mock.calls.map(([request]) => request.appId)).toEqual(['first-device', 'first-device'])
})

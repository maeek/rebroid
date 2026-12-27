import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FileUploadQueue } from './file-upload-queue'
import type { FileUploadItem } from './use-file-uploads'

describe('FileUploadQueue completion', () => {
  it('waits for the confirmed result after byte transfer and keeps failures retryable', () => {
    const item: FileUploadItem = {
      id: 'upload',
      file: new File(['data'], 'document.txt'),
      status: 'uploading',
      progress: 100,
      path: 'document.txt',
      overwrite: false
    }
    const props = { activeCount: 1, onCancel: vi.fn(), onDismiss: vi.fn(), onRetry: vi.fn() }
    const { rerender } = render(
      <FileUploadQueue
        {...props}
        items={[item]}
      />
    )
    expect(screen.getByText('Processing…')).toBeVisible()
    expect(screen.queryByText('Complete')).toBeNull()
    rerender(
      <FileUploadQueue
        {...props}
        activeCount={0}
        items={[{ ...item, status: 'completed' }]}
      />
    )
    expect(screen.getByText('Complete')).toBeVisible()
    expect(screen.queryByRole('progressbar')).toBeNull()
    rerender(
      <FileUploadQueue
        {...props}
        activeCount={0}
        items={[{ ...item, status: 'completed', name: 'document (1).txt' }]}
      />
    )
    expect(screen.getByText('Saved as document (1).txt')).toBeVisible()
    rerender(
      <FileUploadQueue
        {...props}
        activeCount={0}
        items={[{ ...item, status: 'failed' }]}
      />
    )
    expect(screen.queryByText('Complete')).toBeNull()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled()
  })
})

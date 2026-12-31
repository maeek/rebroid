import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FileDropZone } from './file-drop-zone'

describe('FileDropZone', () => {
  it('ignores text drags and delivers file drops only once', () => {
    const onFiles = vi.fn()
    render(
      <FileDropZone onFiles={onFiles}>
        <button type='button'>Upload</button>
      </FileDropZone>
    )
    const upload = screen.getByRole('button', { name: 'Upload' })
    fireEvent.dragEnter(upload, { dataTransfer: { types: ['text/plain'] } })
    expect(screen.queryByRole('status', { name: 'File drop feedback' })).toBeNull()
    const file = new File(['apk'], 'example.apk')
    const dataTransfer = { types: ['Files'], files: [file] }
    fireEvent.dragEnter(upload, { dataTransfer })
    expect(screen.getByRole('status', { name: 'File drop feedback' })).toHaveTextContent('Drop files to upload')
    fireEvent.drop(upload, { dataTransfer })
    expect(onFiles).toHaveBeenCalledExactlyOnceWith([file])
  })
})

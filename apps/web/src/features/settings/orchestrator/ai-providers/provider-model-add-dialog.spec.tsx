import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ProviderModelAddDialog } from './provider-model-add-dialog'

const props = () => ({
  open: true,
  isSubmitting: false,
  isLoadingRemoteModels: false,
  providerKind: 'ollama',
  remoteModels: [
    { id: 'Exact/Model:Q4', label: 'Screen model', parameterSize: '7B', capabilities: { vision: true } },
    { id: 'text:latest', label: 'text:latest' },
    { id: 'configured', label: 'Already configured' }
  ],
  configuredModelIds: ['configured'],
  remoteModelsError: null,
  onLoadRemoteModels: vi.fn(),
  onOpenChange: vi.fn(),
  onAddExisting: vi.fn().mockResolvedValue(true),
  onDownload: vi.fn().mockResolvedValue(undefined)
})

describe('add provider model', () => {
  it('starts a download and prevents closing while the request is pending', async () => {
    const callbacks = props()
    let complete: () => void = () => undefined
    callbacks.onDownload.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          complete = resolve
        })
    )
    render(<ProviderModelAddDialog {...callbacks} />)
    fireEvent.click(screen.getByRole('button', { name: 'Download with Ollama' }))
    fireEvent.change(screen.getByLabelText('Model ID'), { target: { value: 'model:tag' } })
    fireEvent.click(screen.getByRole('button', { name: 'Download and add' }))
    expect(screen.getByRole('button', { name: 'Starting download…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(callbacks.onDownload).toHaveBeenCalledWith('model:tag', '')
    complete()
    await waitFor(() => expect(callbacks.onOpenChange).toHaveBeenCalledWith(false))
    expect(callbacks.onAddExisting).not.toHaveBeenCalled()
  })
})

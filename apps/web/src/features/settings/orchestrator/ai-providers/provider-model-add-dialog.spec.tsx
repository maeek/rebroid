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
  it('picks a listed model first, then adds it with defaults from its capabilities', async () => {
    const callbacks = props()
    render(<ProviderModelAddDialog {...callbacks} />)
    expect(screen.queryByRole('radio', { name: /Already configured/ })).toBeNull()
    const continueButton = screen.getByRole('button', { name: 'Continue' })
    expect(continueButton).toBeDisabled()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search models' }), { target: { value: 'screen' } })
    expect(screen.queryByRole('radio', { name: /text:latest/ })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /Screen model/ }))
    fireEvent.click(continueButton)

    expect(screen.getByLabelText('Display name')).toHaveValue('Screen model')
    expect(screen.getByRole('checkbox', { name: /Screen understanding/ })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Add model' }))
    await waitFor(() =>
      expect(callbacks.onAddExisting).toHaveBeenCalledWith('Exact/Model:Q4', 'Screen model', [
        'controller',
        'planner',
        'vision'
      ])
    )
    expect(callbacks.onDownload).not.toHaveBeenCalled()
    expect(callbacks.onOpenChange).toHaveBeenCalledWith(false)
  })

  it('goes back to the list from the details step', () => {
    render(<ProviderModelAddDialog {...props()} />)
    fireEvent.click(screen.getByRole('radio', { name: /text:latest/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('checkbox', { name: /Screen understanding/ })).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('searchbox', { name: 'Search models' })).toBeInTheDocument()
  })

  it('registers an unlisted model ID without starting a download and retains failed drafts', async () => {
    const callbacks = props()
    callbacks.onAddExisting.mockResolvedValue(false)
    render(<ProviderModelAddDialog {...callbacks} />)
    fireEvent.click(screen.getByRole('button', { name: 'Enter model ID' }))
    fireEvent.change(screen.getByLabelText('Model ID'), { target: { value: 'custom:tag' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add model' }))
    await waitFor(() =>
      expect(callbacks.onAddExisting).toHaveBeenCalledWith('custom:tag', '', ['controller', 'planner'])
    )
    expect(callbacks.onDownload).not.toHaveBeenCalled()
    expect(callbacks.onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Add model' })).toBeEnabled()
  })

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

  it('shows listing errors with a retry and still allows entering an ID', () => {
    const callbacks = props()
    render(
      <ProviderModelAddDialog
        {...callbacks}
        remoteModelsError='Provider could not be reached.'
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Provider could not be reached.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(callbacks.onLoadRemoteModels).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Enter model ID' }))
    fireEvent.change(screen.getByLabelText('Model ID'), { target: { value: 'configured' } })
    expect(screen.getByLabelText('Model ID')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
  })
})

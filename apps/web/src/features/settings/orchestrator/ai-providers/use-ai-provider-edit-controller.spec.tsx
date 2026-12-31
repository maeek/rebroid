import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { OrchestratorAiProviderEditPageClient } from './orchestrator-ai-provider-edit-page-client'
import { emptyModel, emptyProvider } from './provider-form-model'
import { useAiProviderEditController } from './use-ai-provider-edit-controller'
import type { AutomationAiProvider, AutomationAiProviderModel } from '@/shared/contracts/ai-provider'

const mocks = vi.hoisted(() => ({
  add: vi.fn(),
  download: vi.fn(),
  progress: vi.fn(),
  list: vi.fn(),
  lookup: vi.fn(),
  save: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  toast: vi.fn()
}))
vi.mock('next/navigation', () => {
  const router = { refresh: mocks.refresh, replace: mocks.replace, push: mocks.push }
  return { usePathname: () => '/admin/integrations/ai-providers/local', useRouter: () => router }
})
vi.mock('@/lib/http/bff', () => ({ getBff: mocks.lookup }))
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))
vi.mock('@/server/orchestrator/settings/actions', () => ({
  createAutomationAiProviderModelAction: mocks.add,
  downloadAutomationAiProviderModelAction: mocks.download,
  getAutomationAiProviderModelDownloadAction: mocks.progress,
  listAutomationAiProviderRemoteModelsAction: mocks.list,
  updateAutomationAiProviderAction: mocks.save
}))
const provider = { ...emptyProvider(), id: 'local', label: 'Local', apiKey: '********' }

describe('provider editor persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.lookup.mockResolvedValue([])
  })
  afterEach(() => vi.useRealTimers())

  it('keeps the connection draft until leaving is confirmed', async () => {
    const queryClient = new QueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <OrchestratorAiProviderEditPageClient initialProvider={provider} />
      </QueryClientProvider>
    )
    expect(screen.queryByLabelText('Base URL')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Change endpoint' }))
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'http://draft:11434' } })
    expect(screen.getByRole('region', { name: 'Unsaved changes' })).toBeInTheDocument()

    const leave = () => fireEvent.click(screen.getByRole('link', { name: 'AI providers' }))
    leave()
    fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }))
    expect(screen.getByLabelText('Base URL')).toHaveValue('http://draft:11434')
    expect(mocks.push).not.toHaveBeenCalled()

    leave()
    fireEvent.click(await screen.findByRole('button', { name: 'Leave page' }))
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/admin/integrations/ai-providers')
    expect(screen.getByLabelText('Base URL')).toHaveValue(provider.baseUrl)
  })

  it('marks individual connection edits, keeps them after failure, and clears them after saving or discarding', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <OrchestratorAiProviderEditPageClient initialProvider={provider} />
      </QueryClientProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Change endpoint' }))
    const url = screen.getByLabelText('Base URL')
    const key = screen.getByLabelText('API key')
    const enabled = screen.getByRole('switch', { name: 'Available for automation' })
    expect(url).not.toHaveAccessibleDescription(/Unsaved change/)
    fireEvent.change(url, { target: { value: 'http://other:1234' } })
    expect(url).toHaveAccessibleDescription(/Unsaved change/)
    expect(key).not.toHaveAccessibleDescription(/Unsaved change/)
    fireEvent.change(url, { target: { value: provider.baseUrl } })
    expect(url).not.toHaveAccessibleDescription(/Unsaved change/)
    fireEvent.change(key, { target: { value: 'replacement-key' } })
    fireEvent.click(enabled)
    expect(key).toHaveAccessibleDescription(/Unsaved change/)
    expect(enabled).toHaveAccessibleDescription(/Unsaved change/)
    mocks.save.mockRejectedValueOnce(new Error('Unavailable'))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'danger' })))
    expect(key).toHaveAccessibleDescription(/Unsaved change/)
    mocks.save.mockImplementation(({ input }: { input: AutomationAiProvider }) =>
      Promise.resolve(actionOk({ ...input, apiKey: '********' }))
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(key).not.toHaveAccessibleDescription(/Unsaved change/))
    expect(key).toHaveValue('********')
    expect(enabled).not.toHaveAccessibleDescription(/Unsaved change/)
    fireEvent.change(url, { target: { value: 'http://draft:1234' } })
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(url).toHaveValue(provider.baseUrl)
    expect(url).not.toHaveAccessibleDescription(/Unsaved change/)
  })

  it('restores and watches an active Ollama download on entry without starting another download', async () => {
    vi.useFakeTimers()
    const job = {
      id: 'restored',
      providerId: 'local',
      modelId: 'model:tag',
      status: 'running',
      message: 'Downloading layer',
      percent: 25
    }
    mocks.lookup.mockResolvedValueOnce([job])
    mocks.progress.mockResolvedValueOnce(actionOk({ ...job, status: 'completed', percent: 100 }))
    const { result } = renderHook(() => useAiProviderEditController({ ...provider, kind: 'ollama' }), {
      wrapper: QueryClientWrapper
    })
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(result.current.modelDownloads['model:tag']).toEqual(job)
    expect(mocks.lookup).toHaveBeenCalledWith(
      '/api/bff/platform/ai-providers/local/model-downloads',
      expect.any(AbortSignal)
    )
    expect(mocks.download).not.toHaveBeenCalled()
    expect(result.current.modelRows).toHaveLength(0)

    await act(async () => vi.advanceTimersByTimeAsync(1500))
    expect(mocks.progress).toHaveBeenCalledWith({ providerId: 'local', downloadId: 'restored' })
    expect(result.current.modelRows[0]?.id).toBe('model:tag')
    expect(result.current.isDirty).toBe(false)
  })

  it('retries transient progress errors without failing the download or overlapping requests', async () => {
    vi.useFakeTimers()
    const job = {
      id: 'job',
      providerId: 'local',
      modelId: 'model',
      status: 'queued',
      message: 'Queued',
      createdAt: '',
      updatedAt: ''
    }
    mocks.download.mockResolvedValue(actionOk(job))
    mocks.progress.mockRejectedValueOnce(new Error('Temporary network error'))
    const { result } = renderHook(() => useAiProviderEditController(provider), {
      wrapper: QueryClientWrapper
    })
    await act(async () => {
      await result.current.downloadModel('model')
    })
    expect(result.current.isDirty).toBe(false)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500)
    })
    expect(result.current.modelDownloads.model.status).toBe('queued')
    let complete: (value: unknown) => void = () => undefined
    mocks.progress.mockImplementation(
      () =>
        new Promise(resolve => {
          complete = resolve
        })
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000)
    })
    expect(mocks.progress).toHaveBeenCalledTimes(2)
    await act(async () => {
      complete(actionOk({ ...job, status: 'completed' }))
      await Promise.resolve()
    })
    expect(result.current.modelDownloads.model.status).toBe('completed')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000)
    })
    expect(mocks.progress).toHaveBeenCalledTimes(2)
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })

  it('registers the exact model ID and selected purposes immediately without creating an unsaved draft', async () => {
    mocks.add.mockImplementation(({ model }: { model: AutomationAiProviderModel }) => Promise.resolve(actionOk(model)))
    const { result } = renderHook(() => useAiProviderEditController(provider), {
      wrapper: QueryClientWrapper
    })
    await act(async () => {
      expect(await result.current.addModel('Exact/Model:Q4', 'Screen model', ['vision'])).toBe(true)
    })
    expect(mocks.add).toHaveBeenCalledWith({
      providerId: 'local',
      model: expect.objectContaining({
        id: 'Exact/Model:Q4',
        label: 'Screen model',
        roles: ['vision'],
        defaultFor: ['vision']
      })
    })
    expect(result.current.provider.models[0].id).toBe('Exact/Model:Q4')
    expect(result.current.isDirty).toBe(false)
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it('blocks immediate model operations on an unsaved connection and discards to the saved baseline', async () => {
    const { result } = renderHook(() => useAiProviderEditController(provider), {
      wrapper: QueryClientWrapper
    })
    act(() => result.current.updateProvider({ baseUrl: 'http://other:1234' }))
    expect(result.current.isDirty).toBe(true)
    await act(async () => {
      expect(await result.current.addModel('model')).toBe(false)
    })
    await expect(result.current.downloadModel('model')).rejects.toThrow('Save or discard')
    expect(mocks.add).not.toHaveBeenCalled()
    expect(mocks.download).not.toHaveBeenCalled()
    act(() => result.current.discardChanges())
    expect(result.current.provider.baseUrl).toBe(provider.baseUrl)
    expect(result.current.isDirty).toBe(false)
  })

  it('retains draft model settings after failure and preserves credentials and transport in save payloads', async () => {
    const initial = {
      ...provider,
      models: [{ ...emptyModel(), id: 'model', defaultFor: ['controller' as const, 'planner' as const] }]
    }
    const { result } = renderHook(() => useAiProviderEditController(initial), {
      wrapper: QueryClientWrapper
    })
    act(() => result.current.updateModel(0, { settings: { temperature: 0.4 }, label: 'Renamed' }))
    mocks.save.mockRejectedValueOnce(new Error('Unavailable'))
    await act(async () => {
      await result.current.saveProvider()
    })
    expect(result.current.isDirty).toBe(true)
    expect(result.current.provider.models[0].settings.temperature).toBe(0.4)
    mocks.save.mockImplementation(({ input }: { input: AutomationAiProvider }) => Promise.resolve(actionOk(input)))
    await act(async () => {
      await result.current.saveProvider()
    })
    expect(mocks.save).toHaveBeenLastCalledWith({
      providerId: 'local',
      input: expect.objectContaining({
        apiKey: '********',
        protocol: provider.protocol,
        serverFlavor: provider.serverFlavor,
        models: [expect.objectContaining({ id: 'model', label: 'Renamed', settings: { temperature: 0.4 } })]
      })
    })
    expect(result.current.isDirty).toBe(false)
  })

  it('says why the orchestrator refused to save', async () => {
    const { result } = renderHook(() => useAiProviderEditController(provider), { wrapper: QueryClientWrapper })
    mocks.save.mockResolvedValueOnce(actionError({ message: 'This provider ID is already in use.' }))
    await act(async () => {
      await result.current.saveProvider()
    })
    expect(mocks.toast).toHaveBeenLastCalledWith(
      expect.objectContaining({ variant: 'danger', detail: 'This provider ID is already in use.' })
    )
  })

  it('prevents duplicate registration requests while the first is pending', async () => {
    let complete: (value: unknown) => void = () => undefined
    mocks.add.mockImplementation(
      () =>
        new Promise(resolve => {
          complete = resolve
        })
    )
    const { result } = renderHook(() => useAiProviderEditController(provider), {
      wrapper: QueryClientWrapper
    })
    let request: Promise<boolean>
    act(() => {
      request = result.current.addModel('model')
    })
    await act(async () => {
      expect(await result.current.addModel('model')).toBe(false)
    })
    expect(mocks.add).toHaveBeenCalledTimes(1)
    await act(async () => {
      complete(actionOk({ ...emptyModel(), id: 'model', label: 'model' }))
      await request
    })
    await waitFor(() => expect(result.current.provider.models).toHaveLength(1))
  })
})

import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { emptyModel, emptyProvider } from './provider-form-model'
import { useAiProviderEditController } from './use-ai-provider-edit-controller'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'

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

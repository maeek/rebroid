import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { pullPlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { ActionResultError, actionError, actionOk } from '@/shared/actions/action-result'
import { imagePullKey, useRuntimeImagePulls } from './use-runtime-image-pull'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/platform/image-actions', () => ({ pullPlatformImageAction: vi.fn() }))

const nginx = { hostId: 'local', registry: 'docker-hub', image: 'nginx' } as const
const redis = { hostId: 'local', registry: 'from-reference', image: 'redis:8' } as const
const started = (id: string, image: string) =>
  actionOk({ id, image, hostId: 'local', phase: 'queued' as const, replacesId: 'sha256:old' })
const progress = (id: string, phase: string, replaced: object | null = null) => ({
  id,
  image: '',
  hostId: 'local',
  phase,
  replaced
})

const setup = () => {
  const onPulled = vi.fn()
  const { result } = renderHook(() => useRuntimeImagePulls(onPulled))
  return { result, onPulled }
}

beforeEach(() => vi.resetAllMocks())

describe('useRuntimeImagePulls', () => {
  it('follows several pulls and drops each that went well', async () => {
    vi.mocked(pullPlatformImageAction)
      .mockResolvedValueOnce(started('one', 'docker.io/nginx:latest'))
      .mockResolvedValueOnce(started('two', 'docker.io/redis:8'))
    vi.mocked(getBff).mockImplementation(path =>
      Promise.resolve(
        path.includes('/one')
          ? progress('one', 'transferring-layers')
          : progress('two', 'pulled', { newer: true, containers: 0 })
      )
    )
    const { result, onPulled } = setup()
    await act(async () => {
      await expect(result.current.request(nginx)).resolves.toBeNull()
      await result.current.pull(redis)
    })

    await waitFor(() => expect(result.current.pulls.map(({ image }) => image)).toEqual(['nginx']))
    expect(result.current.phases.get(imagePullKey('local', 'docker.io/library/nginx:latest'))).toBe(
      'transferring-layers'
    )
    expect(onPulled).toHaveBeenCalledOnce()
    expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: '“redis:8” pulled' }))
    expect(getBff).toHaveBeenCalledWith(
      '/api/bff/platform/image-pulls/two?replaces=sha256%3Aold',
      expect.any(AbortSignal)
    )
  })

  it('pulls the same image on the same host once at a time', async () => {
    vi.mocked(pullPlatformImageAction).mockResolvedValue(started('one', 'docker.io/nginx:latest'))
    vi.mocked(getBff).mockResolvedValue(progress('one', 'queued'))
    const { result } = setup()
    await act(async () => {
      await Promise.all([
        result.current.pull(nginx),
        result.current.pull({ ...nginx, registry: 'from-reference', image: 'docker.io/library/nginx:latest' })
      ])
    })
    expect(pullPlatformImageAction).toHaveBeenCalledOnce()
    expect(result.current.pulls).toHaveLength(1)
  })

  it('keeps a pull that left containers on the old image until it is dismissed', async () => {
    vi.mocked(pullPlatformImageAction).mockResolvedValue(started('one', 'docker.io/nginx:latest'))
    vi.mocked(getBff).mockResolvedValue(progress('one', 'pulled', { newer: true, containers: 2 }))
    const { result } = setup()
    await act(() => result.current.pull(nginx))
    await waitFor(() => expect(result.current.pulls[0]).toMatchObject({ phase: 'pulled', oldContainers: 2 }))
    expect(result.current.phases.size).toBe(0)
    act(() => result.current.dismiss(imagePullKey('local', 'nginx')))
    expect(result.current.pulls).toEqual([])
  })

  it('says when the host had the newest image already', async () => {
    vi.mocked(pullPlatformImageAction).mockResolvedValue(started('one', 'docker.io/nginx:latest'))
    vi.mocked(getBff).mockResolvedValue(progress('one', 'pulled', { newer: false, containers: 0 }))
    const { result } = setup()
    await act(() => result.current.pull(nginx))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: '“nginx” is already the newest image' }))
    )
  })

  it('answers a form why a pull was refused, and shows the refusal of any other pull', async () => {
    vi.mocked(pullPlatformImageAction).mockResolvedValue(actionError({ message: 'The host is away.' }))
    const { result } = setup()
    await act(async () => {
      await expect(result.current.request(nginx)).resolves.toMatchObject({ message: 'The host is away.' })
    })
    expect(result.current.pulls).toEqual([])

    await act(() => result.current.pull(nginx))
    expect(result.current.pulls[0]).toMatchObject({ phase: 'failed', failure: { message: 'The host is away.' } })

    vi.mocked(pullPlatformImageAction).mockResolvedValue(started('two', 'docker.io/nginx:latest'))
    vi.mocked(getBff).mockResolvedValue(progress('two', 'queued'))
    await act(() => result.current.pull(nginx))
    expect(result.current.pulls).toHaveLength(1)
    expect(result.current.pulls[0]).toMatchObject({ phase: 'queued', failure: null })
  })

  it('asks again after a lost answer, and stops once the job is unknown', async () => {
    vi.mocked(pullPlatformImageAction).mockResolvedValue(started('one', 'docker.io/nginx:latest'))
    vi.mocked(getBff)
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValue(new ActionResultError({ message: 'Gone', code: 'not_found', requestId: 'r-1' }))
    const { result } = setup()
    await act(() => result.current.pull(nginx))
    await waitFor(() => expect(result.current.pulls[0].stale).toBe(true))
    await waitFor(() => expect(result.current.pulls[0].phase).toBe('failed'), { timeout: 3000 })
    expect(result.current.pulls[0]).toMatchObject({
      stale: false,
      failure: { messageKey: 'platform.imagePull.unconfirmedMessage', requestId: 'r-1' }
    })
  })
})

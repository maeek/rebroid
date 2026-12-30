import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { pullPlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { ActionResultError, actionError, actionOk } from '@/shared/actions/action-result'
import { imagePullKey, useRuntimeImagePulls } from './use-runtime-image-pull'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => router }))
vi.mock('@/server/orchestrator/platform/image-actions', () => ({ pullPlatformImageAction: vi.fn() }))

const router = { push: vi.fn() }
const attic = { id: '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01', name: 'Attic' }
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

const setup = (hosts?: Parameters<typeof useRuntimeImagePulls>[1]) => {
  const onPulled = vi.fn()
  const { result } = renderHook(() => useRuntimeImagePulls(onPulled, hosts))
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

  it('leads to the containers that stay on the old image, and names the agent when there are several', async () => {
    vi.mocked(pullPlatformImageAction).mockResolvedValue(started('one', 'docker.io/nginx:latest'))
    vi.mocked(getBff).mockResolvedValue(progress('one', 'pulled', { newer: true, containers: 2 }))
    const { result } = setup([{ id: 'local', name: 'Rebroid' }, attic] as never)
    await act(() => result.current.pull({ ...nginx, hostId: attic.id }))
    await waitFor(() => expect(result.current.pulls).toEqual([]))
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        description: '2 containers still run the old image.',
        detail: 'On agent Attic',
        variant: 'success'
      })
    )
    vi.mocked(toast).mock.calls[0][0].action?.onClick()
    expect(router.push).toHaveBeenCalledWith(`/admin/docker/containers?image=sha256%3Aold&host=${attic.id}`)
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

  it('answers a form why a pull was refused, and offers to try any other refused pull again', async () => {
    vi.mocked(pullPlatformImageAction).mockResolvedValue(actionError({ message: 'The host is away.' }))
    const { result } = setup()
    await act(async () => {
      await expect(result.current.request(nginx)).resolves.toMatchObject({ message: 'The host is away.' })
    })
    expect(result.current.pulls).toEqual([])
    expect(toast).not.toHaveBeenCalled()

    await act(() => result.current.pull(nginx))
    expect(result.current.pulls).toEqual([])
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Could not pull “nginx”',
        description: expect.stringContaining('The host is away.') as string,
        variant: 'danger'
      })
    )

    vi.mocked(pullPlatformImageAction).mockResolvedValue(started('two', 'docker.io/nginx:latest'))
    vi.mocked(getBff).mockResolvedValue(progress('two', 'queued'))
    await act(async () => vi.mocked(toast).mock.calls[0][0].action?.onClick())
    await waitFor(() => expect(result.current.pulls).toMatchObject([{ phase: 'queued' }]))
  })

  it('asks again after a lost answer, and does not offer to repeat a pull that may still run', async () => {
    vi.mocked(pullPlatformImageAction).mockResolvedValue(started('one', 'docker.io/nginx:latest'))
    vi.mocked(getBff)
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValue(new ActionResultError({ message: 'Gone', code: 'not_found', requestId: 'r-1' }))
    const { result } = setup()
    await act(() => result.current.pull(nginx))
    await waitFor(() => expect(result.current.pulls[0].stale).toBe(true))
    await waitFor(() => expect(result.current.pulls).toEqual([]), { timeout: 3000 })
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'The pull of “nginx” could not be confirmed',
        requestId: 'r-1',
        action: undefined
      })
    )
  })
})

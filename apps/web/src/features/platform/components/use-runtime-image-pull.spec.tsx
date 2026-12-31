import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { pullPlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { useRuntimeImagePulls } from './use-runtime-image-pull'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => router }))
vi.mock('@/server/orchestrator/platform/image-actions', () => ({ pullPlatformImageAction: vi.fn() }))

const router = { push: vi.fn() }
const attic = { id: '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01', name: 'Attic' }
const nginx = { hostId: 'local', registry: 'docker-hub', image: 'nginx' } as const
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
})

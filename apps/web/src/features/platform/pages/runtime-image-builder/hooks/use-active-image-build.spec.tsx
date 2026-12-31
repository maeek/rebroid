import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { useActiveImageBuild } from './use-active-image-build'
import type { ContainerImageBuildJob } from '@/shared/contracts/platform'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
const job = { id: 'job-1', status: 'running' } as ContainerImageBuildJob
describe('active image build', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
  })
  it('does not replace another selected build with an old response', async () => {
    let finish!: (value: ContainerImageBuildJob) => void
    vi.mocked(getBff).mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve
        })
    )
    const { result } = renderHook(() => useActiveImageBuild(job))
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    vi.mocked(sendBff).mockResolvedValue({ ...job, status: 'cancelled' })
    await act(() => result.current.cancelBuild())
    await act(() =>
      result.current.startBuild(() => Promise.resolve({ ...job, id: 'job-2', status: 'queued' }), 'Build started')
    )
    await act(async () => {
      finish(job)
      await Promise.resolve()
    })
    expect(result.current.activeJob?.id).toBe('job-2')
  })
})

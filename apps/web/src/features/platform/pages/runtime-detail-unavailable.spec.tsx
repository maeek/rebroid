import { fireEvent, render, screen } from '@testing-library/react'
import { notFound, unstable_rethrow } from 'next/navigation'
import { describe, expect, it, vi } from 'vitest'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { loadRuntimeContainerDetailPageData } from './runtime-container-detail/page-data.server'
import { RuntimeContainerDetailPageEntry } from './runtime-container-detail/page-entry'
import type { ContainerResourceView } from '@/shared/model/container-resource-href'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('not found')
  }),
  usePathname: () => '/',
  useRouter: () => ({ refresh }),
  unstable_rethrow: vi.fn()
}))

vi.mock('./runtime-container-detail/page-data.server', () => ({
  loadRuntimeContainerDetailPageData: vi.fn()
}))

const loadPage = (hostId = 'local', view: ContainerResourceView = 'logs') =>
  RuntimeContainerDetailPageEntry({
    params: Promise.resolve({ hostId, id: 'app' }),
    view
  })

describe('runtime detail failures', () => {
  it('offers retry for an outage without exposing internal error text', async () => {
    vi.mocked(loadRuntimeContainerDetailPageData).mockRejectedValueOnce(
      new OrchestratorRequestError('private host detail', 503, 'ref-123')
    )
    render(await loadPage())
    expect(loadRuntimeContainerDetailPageData).toHaveBeenLastCalledWith({ hostId: 'local', id: 'app' }, 'logs')
    expect(screen.getByRole('alert')).toHaveTextContent('Container details unavailable')
    fireEvent.click(screen.getByText('Error details'))
    expect(screen.getByText('Reference: ref-123')).toBeVisible()
    expect(screen.queryByText('private host detail')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refresh).toHaveBeenCalledOnce()
  })

  it('says that the container engine did not answer', async () => {
    vi.mocked(loadRuntimeContainerDetailPageData).mockRejectedValueOnce(
      new OrchestratorRequestError('connect ENOENT', 503, 'ref-123', { code: 'container_engine_unavailable' })
    )
    render(await loadPage())
    expect(screen.getByRole('alert')).toHaveTextContent('Container details unavailable')
    expect(screen.getByRole('alert')).toHaveTextContent('Rebroid got no answer from Docker or Podman.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  })

  it('provides a return link for a removed resource without retrying it', async () => {
    vi.mocked(loadRuntimeContainerDetailPageData).mockRejectedValueOnce(new OrchestratorRequestError('missing', 404))
    render(await loadPage())
    expect(screen.getByRole('heading', { name: 'Container not found' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Back to containers' })).toHaveAttribute('href', '/admin/docker/containers')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('has no terminal page for a container of another host', async () => {
    vi.mocked(loadRuntimeContainerDetailPageData).mockClear()
    await expect(loadPage('host-2', 'terminal')).rejects.toThrow('not found')
    expect(notFound).toHaveBeenCalledOnce()
    expect(loadRuntimeContainerDetailPageData).not.toHaveBeenCalled()
  })

  it('preserves framework redirects instead of converting them into feedback', async () => {
    const redirect = new Error('redirect')
    vi.mocked(unstable_rethrow).mockImplementationOnce(() => {
      throw redirect
    })
    vi.mocked(loadRuntimeContainerDetailPageData).mockRejectedValueOnce(redirect)
    await expect(loadPage()).rejects.toBe(redirect)
  })
})

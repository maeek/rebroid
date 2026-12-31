import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { loadRuntimeContainerDetailPageData } from './runtime-container-detail/page-data.server'
import { RuntimeContainerFrameEntry } from './runtime-container-detail/page-entry'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh }),
  unstable_rethrow: vi.fn()
}))

vi.mock('./runtime-container-detail/page-data.server', () => ({
  loadRuntimeContainerDetailPageData: vi.fn()
}))

const loadPage = () => RuntimeContainerFrameEntry({ hostId: 'local', id: 'app', children: null })

describe('runtime detail failures', () => {
  it('provides a return link for a removed resource without retrying it', async () => {
    vi.mocked(loadRuntimeContainerDetailPageData).mockRejectedValueOnce(new OrchestratorRequestError('missing', 404))
    render(await loadPage())
    expect(screen.getByRole('heading', { name: 'Container not found' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Back to containers' })).toHaveAttribute('href', '/admin/docker/containers')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})

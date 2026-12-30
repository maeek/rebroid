import { fireEvent, render, screen, within } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { WithQueries } from '@/test/with-queries'
import { ProtectedShell } from './protected-shell'

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(() => '/machines'),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() })
}))
vi.mock('@/hooks/use-polling-query', () => ({
  usePollingQuery: vi.fn(() => ({ isLoading: false, mutate: vi.fn() }))
}))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn().mockResolvedValue({ running: [], ended: [], hasMore: false }) }))
vi.mock('./restore-in-progress-notice', () => ({ RestoreInProgressNotice: () => null }))

describe('protected shell service health', () => {
  afterEach(() => {
    vi.mocked(usePathname).mockReturnValue('/machines')
    vi.unstubAllGlobals()
  })

  it('omits diagnostics polling for a non-admin account', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    render(
      <TooltipProvider>
        <FeatureFlagsProvider manifest={null}>
          <ProtectedShell user={{ name: 'Test user', avatarDataUrl: null, isPlatformAdmin: false }}>
            Apps
          </ProtectedShell>
        </FeatureFlagsProvider>
      </TooltipProvider>,
      { wrapper: WithQueries }
    )

    expect(vi.mocked(usePollingQuery).mock.calls.map(([key]) => key)).not.toContain('orchestrator:health')
  })

  it.each([
    ['a large screen without a stream', true, false, 5_000],
    ['a large screen with a stream', true, true, 60_000],
    ['a small screen, where the list is read when its menu opens', false, true, undefined]
  ])('keeps the recent devices current on %s', (_, matches, live, intervalMs) => {
    vi.stubGlobal('matchMedia', () => ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    vi.mocked(useStreamLive).mockReturnValue(live)
    render(
      <TooltipProvider>
        <FeatureFlagsProvider manifest={null}>
          <ProtectedShell user={{ name: 'Test user', avatarDataUrl: null, isPlatformAdmin: false }}>
            Apps
          </ProtectedShell>
        </FeatureFlagsProvider>
      </TooltipProvider>,
      { wrapper: WithQueries }
    )
    const options = vi.mocked(usePollingQuery).mock.calls.findLast(([key]) => key === 'navigation:recent-apps')?.[2]
    expect(options?.intervalMs).toBe(intervalMs)
    expect(options?.meta).toEqual(
      matches ? { topics: ['devices', 'virtual-machines', 'container-workspaces'] } : undefined
    )
  })

  it('keeps Health in the System group of the sidebar and the collapsed rail', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    render(
      <TooltipProvider>
        <FeatureFlagsProvider manifest={null}>
          <ProtectedShell user={{ name: 'Admin', avatarDataUrl: null, isPlatformAdmin: true }}>Apps</ProtectedShell>
        </FeatureFlagsProvider>
      </TooltipProvider>,
      { wrapper: WithQueries }
    )
    const sidebar = within(screen.getByRole('complementary', { name: 'Primary navigation' }))
    fireEvent.click(sidebar.getByRole('button', { name: 'Expand System menu' }))
    expect(sidebar.getByRole('link', { name: 'Health' })).toHaveAttribute('href', '/admin/system/health')
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(sidebar.getByRole('button', { name: 'System' })).toBeInTheDocument()
  })

  it('opens the same inventory from the mobile dock and the drawer', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    render(
      <TooltipProvider>
        <FeatureFlagsProvider manifest={null}>
          <ProtectedShell user={{ name: 'Operator', avatarDataUrl: null, isPlatformAdmin: false }}>
            Inventory
          </ProtectedShell>
        </FeatureFlagsProvider>
      </TooltipProvider>,
      { wrapper: WithQueries }
    )
    expect(
      within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('link', { name: 'Machines' })
    ).toHaveAttribute('href', '/machines')
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const drawer = within(screen.getByRole('dialog'))
    expect(drawer.getByRole('link', { name: 'Machines' })).toHaveAttribute('aria-current', 'page')
    expect(drawer.getByRole('button', { name: 'Account: Operator' })).toBeVisible()
    expect(drawer.queryByRole('link', { name: 'Administration' })).toBeNull()
  })

  it('keeps administration navigation in More on small screens', () => {
    vi.mocked(usePathname).mockReturnValue('/admin')
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    render(
      <TooltipProvider>
        <FeatureFlagsProvider manifest={null}>
          <ProtectedShell user={{ name: 'Admin', avatarDataUrl: null, isPlatformAdmin: true }}>
            <h1>Administration</h1>
          </ProtectedShell>
        </FeatureFlagsProvider>
      </TooltipProvider>,
      { wrapper: WithQueries }
    )

    expect(screen.queryByRole('combobox', { name: 'Administration section' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const drawer = within(screen.getByRole('dialog'))
    expect(drawer.getByRole('link', { name: 'Administration' })).toHaveAttribute('aria-current', 'page')
    expect(drawer.getByRole('list', { name: 'Administration sections' })).toBeVisible()
  })
})

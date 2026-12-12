import { fireEvent, render, screen, within } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { ProtectedShell } from './protected-shell'

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(() => '/devices'),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() })
}))
vi.mock('@/hooks/use-polling-query', () => ({
  usePollingQuery: vi.fn(() => ({ isLoading: false, mutate: vi.fn() }))
}))

describe('protected shell service health', () => {
  afterEach(() => {
    vi.mocked(usePathname).mockReturnValue('/devices')
    vi.unstubAllGlobals()
  })

  it('omits service navigation and diagnostics polling for a non-admin account', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    render(
      <TooltipProvider>
        <FeatureFlagsProvider manifest={null}>
          <ProtectedShell user={{ name: 'Test user', avatarDataUrl: null, isPlatformAdmin: false }}>
            Apps
          </ProtectedShell>
        </FeatureFlagsProvider>
      </TooltipProvider>
    )

    expect(screen.queryByRole('link', { name: 'Services' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(screen.queryByRole('button', { name: 'System' })).toBeNull()
    expect(vi.mocked(usePollingQuery).mock.calls.map(([key]) => key)).not.toContain('orchestrator:health')
  })

  it('keeps System health in the Server group of the sidebar and the collapsed rail', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    render(
      <TooltipProvider>
        <FeatureFlagsProvider manifest={null}>
          <ProtectedShell user={{ name: 'Admin', avatarDataUrl: null, isPlatformAdmin: true }}>Apps</ProtectedShell>
        </FeatureFlagsProvider>
      </TooltipProvider>
    )
    const sidebar = within(screen.getByRole('complementary', { name: 'Primary navigation' }))
    fireEvent.click(sidebar.getByRole('button', { name: 'Expand Server menu' }))
    expect(sidebar.getByRole('link', { name: 'System health' })).toHaveAttribute('href', '/platform/services')
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    expect(sidebar.getByRole('button', { name: 'Server' })).toBeInTheDocument()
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
      </TooltipProvider>
    )
    expect(
      within(screen.getByRole('navigation', { name: 'Mobile navigation' })).getByRole('link', { name: 'Devices' })
    ).toHaveAttribute('href', '/devices')
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const drawer = within(screen.getByRole('dialog'))
    expect(drawer.getByRole('link', { name: 'All devices' })).toHaveAttribute('aria-current', 'page')
    expect(drawer.getByRole('button', { name: 'Account: Operator' })).toBeVisible()
    expect(drawer.queryByRole('link', { name: 'Administration' })).toBeNull()
  })

  it('keeps administration navigation in More on mobile Overview', () => {
    vi.mocked(usePathname).mockReturnValue('/platform')
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    render(
      <TooltipProvider>
        <FeatureFlagsProvider manifest={null}>
          <ProtectedShell user={{ name: 'Admin', avatarDataUrl: null, isPlatformAdmin: true }}>
            <h1>Overview</h1>
          </ProtectedShell>
        </FeatureFlagsProvider>
      </TooltipProvider>
    )

    expect(screen.queryByRole('combobox', { name: 'Administration section' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const drawer = within(screen.getByRole('dialog'))
    expect(drawer.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
    expect(drawer.getByRole('list', { name: 'Administration sections' })).toBeVisible()
  })
})

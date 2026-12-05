import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { inventoryPreviewManifest } from '@/features/platform/services/services-preview'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { ProtectedShell } from './protected-shell'

vi.mock('next/navigation', () => ({
  usePathname: () => '/devices',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() })
}))
vi.mock('@/hooks/use-polling-query', () => ({
  usePollingQuery: vi.fn(() => ({ isLoading: false, mutate: vi.fn() }))
}))

describe('protected shell service health', () => {
  afterEach(() => vi.unstubAllGlobals())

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

  it('shows unified inventory views only with external-device access and marks the active scope', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const shell = (externalAccess: boolean) => (
      <TooltipProvider>
        <FeatureFlagsProvider manifest={inventoryPreviewManifest}>
          <ProtectedShell
            user={{
              name: 'Operator',
              avatarDataUrl: null,
              isPlatformAdmin: false,
              canUseExternalDevices: externalAccess
            }}
          >
            Inventory
          </ProtectedShell>
        </FeatureFlagsProvider>
      </TooltipProvider>
    )
    const { rerender } = render(shell(true))
    const views = screen.queryByRole('navigation', { name: 'Device inventory' })
    if (process.env.NEXT_PUBLIC_DEVICE_NAVIGATION === 'unified') {
      expect(views).toBeVisible()
      expect(within(views!).getByRole('link', { name: 'External' })).toHaveAttribute('aria-current', 'page')
      expect(within(views!).getByRole('link', { name: 'Managed' })).toHaveAttribute('href', '/apps')
    } else {
      expect(views).toBeNull()
    }
    rerender(shell(false))
    expect(screen.queryByRole('navigation', { name: 'Device inventory' })).toBeNull()
  })

  it('starts loading recent apps before the mobile drawer opens and refreshes them on open', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const refresh = vi.fn().mockResolvedValue([])
    vi.mocked(usePollingQuery).mockReturnValue({
      data: undefined,
      error: undefined,
      isLoading: true,
      isValidating: true,
      replaceData: vi.fn(),
      mutate: refresh
    })
    render(
      <TooltipProvider>
        <FeatureFlagsProvider manifest={null}>
          <ProtectedShell user={{ name: 'Test user', avatarDataUrl: null, isPlatformAdmin: false }}>
            Apps
          </ProtectedShell>
        </FeatureFlagsProvider>
      </TooltipProvider>
    )

    expect(usePollingQuery).toHaveBeenLastCalledWith('navigation:recent-apps', expect.any(Function), {
      enabled: true,
      intervalMs: null
    })
    expect(refresh).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(refresh).toHaveBeenCalledOnce()
  })
})

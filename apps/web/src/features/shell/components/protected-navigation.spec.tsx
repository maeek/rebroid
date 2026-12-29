import { fireEvent, render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { ProtectedNavigation } from './protected-navigation'
import type { RecentApp } from '@/shared/contracts/recent-app'

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(() => '/machines'),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() })
}))

const navigation = (recent: RecentApp[] = []) => (
  <QueryClientWrapper>
    <TooltipProvider>
      <FeatureFlagsProvider manifest={null}>
        <ProtectedNavigation
          variant='sidebar'
          initialUser={{ name: 'Admin', avatarDataUrl: null, isPlatformAdmin: true }}
          recentAppsQuery={{ data: recent, mutate: vi.fn() }}
        />
      </FeatureFlagsProvider>
    </TooltipProvider>
  </QueryClientWrapper>
)

const groupButton = (label: string) =>
  screen.getByRole('button', { name: new RegExp(`^(Expand|Collapse) ${label} menu$`) })

describe('workspace navigation', () => {
  it('lists the machines and, for administrators, the administration page, but not the landing page', () => {
    render(navigation())
    expect(screen.getByRole('link', { name: 'Machines' })).toHaveAttribute('href', '/machines')
    expect(screen.getByRole('link', { name: 'Administration' })).toHaveAttribute('href', '/admin')
    expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).not.toContain('/')
  })
})

describe('the current machine', () => {
  const recent: RecentApp[] = [
    { id: 'maps', name: 'Maps', openedAt: 2 },
    { id: 'maps-2', name: 'Maps 2', openedAt: 1 },
    { id: 'pixel', name: 'Pixel', openedAt: 0, href: pagePath('/machines/external/[id]', { id: 'pixel' }) }
  ]
  const current = () =>
    screen
      .getAllByRole('link')
      .filter(link => link.hasAttribute('aria-current'))
      .map(link => link.getAttribute('aria-label') ?? link.textContent)

  afterEach(() => {
    vi.mocked(usePathname).mockReturnValue('/machines')
  })

  it.each([
    ['/machines', 'Machines'],
    ['/machines/android/maps', 'Maps'],
    ['/machines/android/maps/files', 'Maps'],
    ['/machines/external/pixel/connection', 'Pixel'],
    // Without an entry of its own, a machine stands under Machines.
    ['/machines/android/other/files', 'Machines'],
    ['/machines/new', 'Machines']
  ])('marks one entry for %s: %s', (pathname, name) => {
    vi.mocked(usePathname).mockReturnValue(pathname)
    render(navigation(recent))
    expect(current()).toEqual([name])
  })
})

describe('virtual machines navigation', () => {
  it('has no Virtual machines group while the flag is off', () => {
    render(navigation())
    expect(screen.queryByRole('button', { name: /Virtual machines menu$/ })).toBeNull()
    // The hosts of Docker are the same ones.
    expect(screen.getByRole('link', { name: 'Agents' })).toHaveAttribute('href', '/admin/hosts')
  })
})

describe('the page of a group', () => {
  it('opens with the group, which stays open', () => {
    render(navigation())
    const security = screen.getByRole('link', { name: 'Security' })
    expect(security).toHaveAttribute('href', '/admin/security')
    fireEvent.click(security)
    expect(groupButton('Security')).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(security)
    expect(groupButton('Security')).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(groupButton('Security'))
  })
})

describe('administration navigation expansion', () => {
  afterEach(() => {
    vi.mocked(usePathname).mockReturnValue('/machines')
  })

  it('keeps the group of a page left behind open', () => {
    vi.mocked(usePathname).mockReturnValue('/admin/security/users')
    const { rerender } = render(navigation())
    expect(groupButton('Security')).toHaveAttribute('aria-expanded', 'true')
    expect(groupButton('Android')).toHaveAttribute('aria-expanded', 'false')

    vi.mocked(usePathname).mockReturnValue('/admin/android/defaults')
    rerender(navigation())
    expect(groupButton('Security')).toHaveAttribute('aria-expanded', 'true')
    expect(groupButton('Android')).toHaveAttribute('aria-expanded', 'true')
  })

  it('keeps toggled groups when the navigation mounts again', () => {
    vi.mocked(usePathname).mockReturnValue('/admin/security/users')
    const { unmount } = render(navigation())
    fireEvent.click(groupButton('Security'))
    fireEvent.click(groupButton('Android'))
    unmount()

    render(navigation())
    expect(groupButton('Security')).toHaveAttribute('aria-expanded', 'false')
    expect(groupButton('Android')).toHaveAttribute('aria-expanded', 'true')
  })
})

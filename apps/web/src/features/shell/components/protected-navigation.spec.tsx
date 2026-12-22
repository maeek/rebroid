import { fireEvent, render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { ProtectedNavigation } from './protected-navigation'

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(() => '/machines'),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() })
}))

const navigation = () => (
  <TooltipProvider>
    <FeatureFlagsProvider manifest={null}>
      <ProtectedNavigation
        variant='sidebar'
        initialUser={{ name: 'Admin', avatarDataUrl: null, isPlatformAdmin: true }}
      />
    </FeatureFlagsProvider>
  </TooltipProvider>
)

const groupButton = (label: string) =>
  screen.getByRole('button', { name: new RegExp(`^(Expand|Collapse) ${label} menu$`) })

describe('workspace navigation', () => {
  it('opens Machines from All machines without the landing page, and the overview for administrators', () => {
    render(navigation())
    expect(screen.getByRole('link', { name: 'All machines' })).toHaveAttribute('href', '/machines')
    expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/platform')
    expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).not.toContain('/')
  })
})

describe('virtual machines navigation', () => {
  it('has no Virtual machines group while the flag is off', () => {
    render(navigation())
    expect(screen.queryByRole('button', { name: /Virtual machines menu$/ })).toBeNull()
    expect(screen.queryByText('Hosts')).toBeNull()
  })
})

describe('administration navigation expansion', () => {
  afterEach(() => {
    vi.mocked(usePathname).mockReturnValue('/machines')
  })

  it('keeps the group of a page left behind open', () => {
    vi.mocked(usePathname).mockReturnValue('/security/users')
    const { rerender } = render(navigation())
    expect(groupButton('Security')).toHaveAttribute('aria-expanded', 'true')
    expect(groupButton('Android')).toHaveAttribute('aria-expanded', 'false')

    vi.mocked(usePathname).mockReturnValue('/platform/runtime')
    rerender(navigation())
    expect(groupButton('Security')).toHaveAttribute('aria-expanded', 'true')
    expect(groupButton('Android')).toHaveAttribute('aria-expanded', 'true')
  })

  it('keeps toggled groups when the navigation mounts again', () => {
    vi.mocked(usePathname).mockReturnValue('/security/users')
    const { unmount } = render(navigation())
    fireEvent.click(groupButton('Security'))
    fireEvent.click(groupButton('Android'))
    unmount()

    render(navigation())
    expect(groupButton('Security')).toHaveAttribute('aria-expanded', 'false')
    expect(groupButton('Android')).toHaveAttribute('aria-expanded', 'true')
  })
})

import { fireEvent, render, screen } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { ProtectedNavigation } from './protected-navigation'

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(() => '/devices'),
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

describe('administration navigation expansion', () => {
  afterEach(() => {
    vi.mocked(usePathname).mockReturnValue('/devices')
  })

  it('keeps the group of a page left behind open', () => {
    vi.mocked(usePathname).mockReturnValue('/security/users')
    const { rerender } = render(navigation())
    expect(groupButton('Users & groups')).toHaveAttribute('aria-expanded', 'true')
    expect(groupButton('Platform settings')).toHaveAttribute('aria-expanded', 'false')

    vi.mocked(usePathname).mockReturnValue('/platform/runtime')
    rerender(navigation())
    expect(groupButton('Users & groups')).toHaveAttribute('aria-expanded', 'true')
    expect(groupButton('Platform settings')).toHaveAttribute('aria-expanded', 'true')
  })

  it('keeps toggled groups when the navigation mounts again', () => {
    vi.mocked(usePathname).mockReturnValue('/security/users')
    const { unmount } = render(navigation())
    fireEvent.click(groupButton('Users & groups'))
    fireEvent.click(groupButton('Platform settings'))
    unmount()

    render(navigation())
    expect(groupButton('Users & groups')).toHaveAttribute('aria-expanded', 'false')
    expect(groupButton('Platform settings')).toHaveAttribute('aria-expanded', 'true')
  })
})

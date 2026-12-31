import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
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

import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { ShellUserProvider } from '@/shared/model/shell-user-context'
import { SectionPage } from './section-page'

vi.mock('next/navigation', () => ({ usePathname: () => '/admin/security', useRouter: () => ({ push: vi.fn() }) }))

it('links to every page of its part, and says what each is for', () => {
  render(
    <FeatureFlagsProvider manifest={null}>
      <ShellUserProvider user={{ name: 'Admin', avatarDataUrl: null, isPlatformAdmin: true }}>
        <SectionPage
          page='/admin/security'
          glances={{ '/admin/security/users': <span>5 accounts</span> }}
        />
      </ShellUserProvider>
    </FeatureFlagsProvider>
  )
  expect(screen.getByRole('heading', { name: 'Security' })).toBeVisible()
  expect(
    screen
      .getAllByRole('link')
      .map(link => link.getAttribute('href'))
      .filter(href => href?.startsWith('/admin/security/'))
  ).toEqual([
    '/admin/security/users',
    '/admin/security/groups',
    '/admin/security/account-policy',
    '/admin/security/audit-log',
    '/admin/security/security-audit'
  ])
  expect(screen.getByRole('link', { name: /^Audit log/ })).toHaveAttribute('href', '/admin/security/audit-log')
  expect(screen.getByRole('link', { name: /^Audit log/ })).toHaveTextContent('Who did what, and when.')
  expect(screen.getByRole('link', { name: /^Users/ })).toHaveTextContent('5 accounts')
})

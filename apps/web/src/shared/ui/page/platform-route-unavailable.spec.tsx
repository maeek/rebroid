import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ErrorPage from '@/app/(protected)/(standard)/error'
import { ShellUserProvider } from '@/shared/model/shell-user-context'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { PlatformRouteUnavailable } from './platform-route-unavailable'

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ refresh: vi.fn() }) }))

describe('the way back from a page that cannot load', () => {
  const pages = {
    'the error page': (
      <ErrorPage
        error={new Error('x')}
        reset={() => {}}
      />
    ),
    'the default failure view': (
      <PlatformRouteUnavailable
        title='Active runs'
        description=''
      />
    )
  }

  for (const [name, page] of Object.entries(pages)) {
    it(`leads administrators to Overview and others to Machines on ${name}`, () => {
      const as = (isPlatformAdmin: boolean) => (
        <ShellUserProvider user={{ name: 'Ada', avatarDataUrl: null, isPlatformAdmin }}>{page}</ShellUserProvider>
      )
      const { rerender } = render(as(true), { wrapper: QueryClientWrapper })
      expect(screen.getByRole('link', { name: 'Go to overview' })).toHaveAttribute('href', '/admin')
      rerender(as(false))
      expect(screen.getByRole('link', { name: 'Back to machines' })).toHaveAttribute('href', '/machines')
      expect(screen.queryByRole('link', { name: 'Go to overview' })).toBeNull()
    })
  }
})

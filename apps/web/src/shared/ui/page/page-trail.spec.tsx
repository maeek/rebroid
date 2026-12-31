import { render, screen, within } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { describe, expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { ShellUserProvider } from '@/shared/model/shell-user-context'
import { PageTrail, type PageTrailProps } from './page-trail'

vi.mock('next/navigation', () => ({ usePathname: vi.fn() }))

/** Features count as on until they are known. */
const stillLoading = new Promise<null>(() => undefined)

const trail = (isPlatformAdmin: boolean, props: PageTrailProps) => {
  render(
    <FeatureFlagsProvider pendingManifest={stillLoading}>
      <ShellUserProvider
        user={{
          name: 'Ada',
          avatarDataUrl: null,
          isPlatformAdmin,
          permittedKinds: ['virtual-machine'],
          canManageWorkflows: true
        }}
      >
        <PageTrail {...props} />
      </ShellUserProvider>
    </FeatureFlagsProvider>
  )
  const crumbs = within(screen.getByRole('navigation', { name: 'breadcrumb' }))
  return {
    current: crumbs.getAllByRole('listitem').at(-1)?.textContent,
    links: crumbs
      .getAllByRole('link')
      .filter(link => link.textContent)
      .map(link => [link.textContent, link.getAttribute('href')])
  }
}

describe('page trail', () => {
  it('names both resources of an address that has two', () => {
    vi.mocked(usePathname).mockReturnValue('/automations/workflows/w-1/runs/r-1')
    const page = '/automations/workflows/[id]/runs/[run]'
    expect(trail(true, { page, resource: 'Run r-1', parentResource: 'Nightly scan' })).toEqual({
      current: 'Run r-1',
      links: [
        ['Workflows', '/automations/workflows'],
        ['Nightly scan', '/automations/workflows/w-1'],
        ['Runs', '/automations/workflows/w-1/runs']
      ]
    })
  })
})

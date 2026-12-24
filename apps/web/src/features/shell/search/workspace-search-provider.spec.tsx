import { useContext, type ReactNode } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { SettingsSection } from '@/shared/ui/settings/settings-layout'
import { DrawerSearchContext, type WorkspaceSearchSession } from '@/shared/ui/workspace-search/search-context'
import { WorkspaceSearchProvider } from './workspace-search-provider'

vi.mock('next/navigation', () => ({ usePathname: () => '/admin', useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

let session: WorkspaceSearchSession | undefined
function Snapshot() {
  const search = useContext(DrawerSearchContext)
  return <button onClick={() => (session = search?.snapshot())}>Read the page</button>
}

const show = (page: ReactNode) =>
  render(
    <FeatureFlagsProvider>
      <WorkspaceSearchProvider user={{ name: 'Anna', avatarDataUrl: null, isPlatformAdmin: false }}>
        <main>{page}</main>
        <Snapshot />
      </WorkspaceSearchProvider>
    </FeatureFlagsProvider>,
    { wrapper: QueryClientWrapper }
  )
const sections = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Read the page' }))
  return session?.sections ?? []
}

beforeEach(() => {
  session = undefined
  // jsdom lays nothing out, and the search leaves out what is not shown.
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  vi.mocked(getBff).mockResolvedValue([])
})

it('does not take date and list headings or breadcrumbs for results', () => {
  show(
    <>
      <nav aria-label='breadcrumb'>
        <a href='/admin'>Administration</a>
      </nav>
      <h1>Administration</h1>
      <h2>Recent activity</h2>
      <h3>Today</h3>
      <h3>Yesterday</h3>
    </>
  )

  expect(sections()).toEqual([])
})

it('offers the other tabs of a resource and the settings panels', () => {
  show(
    <>
      <ResourceNavigation
        label='Device sections'
        items={[
          { id: 'overview', label: 'Overview', href: appResourceHref('pixel'), current: true },
          { id: 'files', label: 'Files', href: appResourceHref('pixel', 'files') }
        ]}
      />
      <SettingsSection title='Time zone'>
        <h3>Preview</h3>
      </SettingsSection>
    </>
  )

  const [files, timeZone, ...others] = sections()
  expect(others).toEqual([])
  expect(files).toMatchObject({ title: 'Files', category: 'files', href: '/machines/android/pixel/files' })
  expect(timeZone).toMatchObject({ title: 'Time zone' })
  const heading = screen.getByRole('heading', { name: 'Time zone' })
  heading.scrollIntoView = vi.fn()
  timeZone.open?.()
  expect(heading).toHaveFocus()
})

it('opens with Ctrl+K and closes with it again', async () => {
  show(<h1>Administration</h1>)
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })

  expect(await screen.findByRole('combobox', { name: 'Search workspace' })).toBeInTheDocument()
  expect(getBff).toHaveBeenCalledWith('/api/bff/devices/recent', expect.any(AbortSignal))
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

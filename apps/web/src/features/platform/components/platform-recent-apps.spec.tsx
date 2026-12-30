import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { pagePath } from '@/shared/navigation/path'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { PlatformRecentAppsContent } from './platform-recent-apps'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'
import type { RecentApp } from '@/shared/contracts/recent-app'

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() })
}))
vi.mock('@/hooks/use-in-view', () => ({ useInView: () => true }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), getRevalidatedBff: vi.fn(), sendBff: vi.fn() }))

const container: RecentApp = {
  id: 'container:workspace-1',
  name: 'VS Code',
  openedAt: 3,
  href: pagePath('/machines/containers/[id]', { id: 'workspace-1' }),
  status: 'running',
  workspace: { imageId: 'vscode', condition: 'running', canViewScreen: true },
  machine: {
    kind: 'container',
    target: {
      id: 'workspace-1',
      name: 'VS Code',
      image: { id: 'vscode' },
      state: 'running',
      template: { id: 'code' },
      keepsHome: true
    } as ContainerWorkspace,
    abilities: containerWorkspaceAbilities({}, true)
  }
}
const device: RecentApp = { id: 'maps', name: 'Maps', openedAt: 2, status: 'stopped', canDelete: true }

beforeEach(() => {
  vi.mocked(getBff).mockReset().mockResolvedValue({ webpBase64: 'UklG' })
})

it.each([
  {
    shows: 'the machines in the order of the visits',
    apps: [container, device],
    hrefs: ['/machines/containers/workspace-1', '/machines/android/maps']
  },
  { shows: 'New machine while there are none', apps: [], hrefs: ['/machines/new'] }
])('shows $shows', ({ apps, hrefs }) => {
  render(
    <PlatformRecentAppsContent
      apps={apps}
      addDevice={{ href: pagePath('/machines/new'), label: 'New machine' }}
    />,
    { wrapper: QueryClientWrapper }
  )
  const gallery = screen.getByRole('list')
  expect(
    within(gallery)
      .getAllByRole('link')
      .map(link => link.getAttribute('href'))
  ).toEqual(hrefs)
})

it('shows the live picture of a running container, as Machines does', async () => {
  render(<PlatformRecentAppsContent apps={[container]} />, { wrapper: QueryClientWrapper })
  await waitFor(() =>
    expect(screen.getByRole('img', { name: 'Screen of VS Code' })).toHaveAttribute('src', 'data:image/webp;base64,UklG')
  )
  expect(getBff).toHaveBeenCalledWith('/api/bff/container-workspaces/workspace-1/screenshot', expect.any(AbortSignal))
})

it('reads no picture that the account may not see', () => {
  render(
    <PlatformRecentAppsContent
      apps={[{ ...container, workspace: { ...container.workspace!, canViewScreen: false } }]}
    />,
    { wrapper: QueryClientWrapper }
  )
  expect(getBff).not.toHaveBeenCalled()
})

it.each([container, device])('offers every action of $name in its menu', async app => {
  render(<PlatformRecentAppsContent apps={[app]} />, { wrapper: QueryClientWrapper })
  fireEvent.contextMenu(screen.getByRole('link', { name: `Open ${app.name}` }))
  const items = within(await screen.findByRole('menu')).getAllByRole('menuitem')
  expect(items[0]).toHaveTextContent('Open')
  expect(items.map(item => item.textContent)).toContain('Remove from recent')
  expect(items.at(-1)).toHaveTextContent(/^Delete$/)
})

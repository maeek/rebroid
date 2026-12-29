// @vitest-environment jsdom

import type { ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getBff, getRevalidatedBff, sendBff } from '@/lib/http/bff'
import {
  requestApplicationDeletionAction,
  requestApplicationStopAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { dismissRecentAppAction } from '@/server/recent-apps/actions'
import { actionOk } from '@/shared/actions/action-result'
import { useRecentMachineActions } from '@/shared/machine-actions/recent/use-recent-machine-actions'
import * as recentApps from '@/shared/model/recent-apps/recent-apps'
import { pagePath } from '@/shared/navigation/path'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { RecentAppLink } from './recent-app-link'
import type { NavigationVariant } from './protected-navigation-config'
import type { ShellNavigationHandler } from './shell-navigation-handler'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'
import type { RecentApp } from '@/shared/contracts/recent-app'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'
import type { VirtualMachineActionTarget } from '@/shared/contracts/virtual-machines'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-open-app-as-me', () => ({
  useOpenAppAsMe: () => ({ isCloning: false, openAppAsMe: vi.fn() })
}))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  requestApplicationStartAction: vi.fn(),
  requestApplicationStopAction: vi.fn(),
  requestApplicationDeletionAction: vi.fn()
}))
vi.mock('@/hooks/use-virtual-machine-action-runner', () => ({
  useVirtualMachineActionRunner: () => ({
    run: vi.fn(),
    blocks: () => false,
    pending: () => undefined,
    shutdownInFlight: () => false
  })
}))
vi.mock('@/server/orchestrator/container-workspaces/actions', () => ({
  startContainerWorkspaceAction: vi.fn(),
  stopContainerWorkspaceAction: vi.fn(),
  deleteContainerWorkspaceAction: vi.fn(),
  resetContainerWorkspaceHomeAction: vi.fn(),
  setContainerWorkspaceColorAction: vi.fn(),
  setContainerWorkspaceIdleLimitAction: vi.fn()
}))
vi.mock('@/server/orchestrator/remote-desktops/actions', () => ({
  updateRemoteDesktopAction: vi.fn(),
  deleteRemoteDesktopAction: vi.fn()
}))
vi.mock('@/server/recent-apps/actions', () => ({ dismissRecentAppAction: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), getRevalidatedBff: vi.fn(), sendBff: vi.fn() }))

/** The entry in a list of its own, with the menus and dialogs the navigation gives it. */
const Entry = ({
  app,
  variant = 'sidebar',
  onNavigate
}: {
  app: RecentApp
  variant?: NavigationVariant
  onNavigate?: ShellNavigationHandler
}) => {
  const actions = useRecentMachineActions()
  return (
    <>
      <ul>
        <RecentAppLink
          app={app}
          isActive={false}
          variant={variant}
          actions={actions}
          onNavigate={onNavigate}
        />
      </ul>
      {actions.dialogs}
    </>
  )
}
const show = (entry: ReactElement) => {
  const client = new QueryClient()
  return render(entry, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  })
}
const openMenu = async (name: string) => {
  fireEvent.contextMenu(screen.getByRole('link', { name }), { clientX: 10, clientY: 10 })
  return screen.findByRole('menu')
}
const itemsOf = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitem')
    .map(item => item.textContent)

const appStatuses = [
  ['running', 'Running', 'running', true],
  ['provisioning', 'Booting Android', 'android_booting', true],
  ['removing', 'Removing', 'removing', true],
  ['stopped', 'Stopping', 'stopping', true],
  ['stopped', 'Stopped', 'stopped', false],
  ['error', 'Error', 'error', false],
  ['removed', 'Removed', 'removed', false]
] satisfies [RecentApp['status'], string, string, boolean][]

describe.each(['sidebar', 'rail', 'drawer'] satisfies NavigationVariant[])('%s app status', variant => {
  it.each(appStatuses)(
    'renders the indicator for %s (%s) only when applicable',
    (status, statusLabel, statusKey, visible) => {
      show(
        <Entry
          app={{ id: 'app-1', name: 'Test', openedAt: 1, status, statusKey, statusLabel }}
          variant={variant}
        />
      )
      if (visible) expect(screen.getByTitle(statusLabel)).toBeInTheDocument()
      else expect(screen.queryByTitle(statusLabel)).toBeNull()
    }
  )
})

describe('recent app context menu', () => {
  it('highlights the targeted row until its menu closes without changing the current page', async () => {
    show(
      <Entry
        app={{
          id: 'app-1',
          name: 'Test',
          ownerDisplayName: 'Operations',
          openedAt: 1,
          status: 'stopped',
          canStop: true,
          canClone: true
        }}
      />
    )
    const link = screen.getByRole('link', { name: 'Test · Operations' })
    const row = screen.getByRole('listitem')
    expect(row).not.toHaveClass('bg-accent')

    const menu = await openMenu('Test · Operations')
    expect(row).toHaveClass('bg-accent')
    expect(link).not.toHaveAttribute('aria-current')
    expect(itemsOf(menu)).toEqual([
      'Open',
      'Configuration',
      'Export definition',
      'Copy to my devices',
      'Remove from recent'
    ])

    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(row).not.toHaveClass('bg-accent')
  })

  it('omits Stop and Delete for a running app without access', async () => {
    show(<Entry app={{ id: 'app-1', name: 'Test', openedAt: 1, status: 'running', canStop: false }} />)
    expect(itemsOf(await openMenu('Test'))).toEqual([
      'Open',
      'Open live screen',
      'Configuration',
      'Export definition',
      'Remove from recent'
    ])
  })

  it.each([
    ['Stop', requestApplicationStopAction, 'Stop Test?', 'Stop app', /Stopping deletes the temporary profile/],
    ['Delete', requestApplicationDeletionAction, 'Delete Test?', 'Delete app', /delete the app and saved profile data/]
  ] as const)(
    'asks before %s, runs it once confirmed and refreshes the sidebar',
    async (item, action, title, confirm, consequence) => {
      vi.mocked(sendBff).mockResolvedValue({ 'app-1': 'temporary-lost' })
      const request = vi.mocked(action as typeof requestApplicationStopAction)
      request.mockResolvedValue(actionOk({ status: 'stopped', lifecycleStage: 'stopped', message: 'Stopped' }))
      const refresh = vi.spyOn(recentApps, 'notifyRecentAppsUpdated').mockClear()
      const onNavigate = vi.fn()
      show(
        <Entry
          app={{
            id: 'app-1',
            name: 'Test',
            openedAt: 1,
            status: 'running',
            canStop: true,
            canDelete: true,
            deleteRemovesData: true
          }}
          onNavigate={onNavigate}
        />
      )
      fireEvent.click(within(await openMenu('Test')).getByRole('menuitem', { name: item }))
      const dialog = await screen.findByRole('dialog', { name: title })
      expect(await within(dialog).findByText(consequence)).toBeVisible()
      expect(request).not.toHaveBeenCalled()

      fireEvent.click(within(dialog).getByRole('button', { name: confirm }))
      await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
      expect(request).toHaveBeenCalledExactlyOnceWith('app-1')
      expect(onNavigate).not.toHaveBeenCalled()
    }
  )

  it('takes a machine out of the list', async () => {
    vi.mocked(dismissRecentAppAction).mockResolvedValue(actionOk(undefined))
    const refresh = vi.spyOn(recentApps, 'notifyRecentAppsUpdated').mockClear()
    show(<Entry app={{ id: 'app-1', name: 'Test', openedAt: 1 }} />)
    fireEvent.click(within(await openMenu('Test')).getByRole('menuitem', { name: 'Remove from recent' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(dismissRecentAppAction).toHaveBeenCalledExactlyOnceWith('app-1')
  })
})

it('loads an authorized sidebar snapshot on focus and closes it when the app stops', async () => {
  const fetchSnapshot = vi.mocked(getRevalidatedBff)
  fetchSnapshot.mockResolvedValue({ dataUrl: 'data:image/webp;base64,AA==' })
  const entry = (status: 'running' | 'stopped') => (
    <Entry app={{ id: 'app-1', name: 'Test', openedAt: 1, status, canViewSnapshot: true }} />
  )
  const view = show(entry('running'))
  expect(fetchSnapshot).not.toHaveBeenCalled()
  fireEvent.focus(screen.getByRole('link', { name: 'Test' }))
  expect(await screen.findByAltText('Latest screenshot of Test')).toBeVisible()
  expect(await openMenu('Test')).toBeVisible()
  expect(screen.queryByAltText('Latest screenshot of Test')).toBeNull()
  view.rerender(entry('stopped'))
  expect(screen.queryByAltText('Latest screenshot of Test')).toBeNull()
})

describe('recent machine kind glyph', () => {
  it.each([
    ['a managed device', { id: 'app-1', name: 'Test', openedAt: 1 }, 'android'],
    [
      'an external device',
      { id: 'ext-1', name: 'Phone', openedAt: 1, connectionHref: pagePath('/machines/external/[id]', { id: 'ext-1' }) },
      'external'
    ],
    [
      'a virtual machine',
      {
        id: 'vm:local:6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
        name: 'Build server',
        openedAt: 1,
        href: pagePath('/machines/vm/[hostId]/[uuid]', {
          hostId: 'local',
          uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
        }),
        vm: {
          hostId: 'local',
          uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01',
          hostName: 'local',
          icon: 'ubuntu',
          state: 'running',
          stateReason: 'booted',
          stale: false,
          canViewScreen: false
        }
      },
      'vm'
    ],
    [
      'a container',
      {
        id: 'container:workspace-1',
        name: 'VS Code',
        openedAt: 1,
        href: pagePath('/machines/containers/[id]', { id: 'workspace-1' }),
        status: 'running',
        workspace: { imageId: 'vscode', condition: 'running' }
      },
      'workspace'
    ],
    [
      'a remote desktop',
      {
        id: 'remote:desktop-1',
        name: 'Office PC',
        openedAt: 1,
        href: pagePath('/machines/remote/[id]', { id: 'desktop-1' }),
        remote: { protocol: 'rdp', address: 'office.example.com:3389' }
      },
      'remote'
    ]
  ] satisfies [string, RecentApp, string][])('marks %s with its kind', (_label, app, kind) => {
    show(<Entry app={app} />)
    expect(screen.getAllByTestId(`machine-kind-${kind}`)).toHaveLength(1)
  })
})

const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const virtualMachine = {
  machine: { hostId: 'local', uuid, name: 'build', displayName: 'Build server', state: 'running', tags: [] },
  host: { hostId: 'local', name: 'local', state: 'connected', available: true, stale: false }
} as unknown as VirtualMachineActionTarget
const vmEntry: RecentApp = {
  id: `vm:local:${uuid}`,
  name: 'Build server',
  openedAt: 1,
  href: pagePath('/machines/vm/[hostId]/[uuid]', { hostId: 'local', uuid }),
  vm: {
    hostId: 'local',
    uuid,
    hostName: 'local',
    icon: 'windows',
    state: 'running',
    stateReason: 'booted',
    stale: false,
    canViewScreen: true
  },
  machine: { kind: 'vm', target: virtualMachine, abilities: virtualMachineAbilities({}, true) }
}
const workspace = {
  id: 'workspace-1',
  name: 'VS Code',
  image: { id: 'vscode' },
  state: 'running',
  template: { id: 'code' },
  keepsHome: true
} as ContainerWorkspace
const containerEntry: RecentApp = {
  id: 'container:workspace-1',
  name: 'VS Code',
  openedAt: 1,
  href: pagePath('/machines/containers/[id]', { id: 'workspace-1' }),
  status: 'running',
  workspace: { imageId: 'vscode', condition: 'running', canViewScreen: true },
  machine: { kind: 'container', target: workspace, abilities: containerWorkspaceAbilities({}, true) }
}
const remoteEntry: RecentApp = {
  id: 'remote:desktop-1',
  name: 'Office PC',
  openedAt: 1,
  href: pagePath('/machines/remote/[id]', { id: 'desktop-1' }),
  remote: { protocol: 'rdp', address: 'office.example.com:3389' },
  machine: {
    kind: 'remote',
    target: { id: 'desktop-1', name: 'Office PC', protocol: 'rdp' } as RemoteDesktop,
    abilities: remoteDesktopAbilities({}, true),
    available: true
  }
}

describe('recent machines that are no devices', () => {
  it.each([
    ['a virtual machine', vmEntry, ['Shut down', 'Force off', 'Edit']],
    ['a container', containerEntry, ['Open full page', 'Stop', 'Change icon color']],
    ['a remote desktop', remoteEntry, ['Connect', 'Edit']]
  ])('offers what the page of %s offers, with Delete last and in red', async (_label, app, actions) => {
    show(<Entry app={app} />)
    const menu = await openMenu(app.name)
    const items = itemsOf(menu)
    expect(items).toEqual(expect.arrayContaining(['Open', ...actions, 'Remove from recent']))
    expect(items.at(-1)).toBe('Delete')
    expect(within(menu).getByRole('menuitem', { name: 'Open' })).toHaveAttribute('href', app.href)
    expect(within(menu).getByRole('separator')).toBeInTheDocument()

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Delete' }))
    expect(await screen.findByRole('dialog', { name: `Delete ${app.name}?` })).toBeVisible()
  })

  it.each([
    ['a virtual machine', vmEntry, `/api/bff/virtual-machines/machines/local/${uuid}/console/screenshot`],
    ['a container', containerEntry, '/api/bff/container-workspaces/workspace-1/screenshot']
  ])('shows the screen of %s while the entry is hovered or focused', async (_label, app, path) => {
    vi.mocked(getBff).mockReset().mockResolvedValue({ webpBase64: 'UklG' })
    show(<Entry app={app} />)
    expect(getBff).not.toHaveBeenCalled()
    fireEvent.focus(screen.getByRole('link', { name: app.name }))
    expect(await screen.findByAltText(`Latest screenshot of ${app.name}`)).toHaveAttribute(
      'src',
      'data:image/webp;base64,UklG'
    )
    expect(getBff).toHaveBeenCalledExactlyOnceWith(path, expect.any(AbortSignal))
  })

  it.each([
    ['a stopped virtual machine', { ...vmEntry, vm: { ...vmEntry.vm!, state: 'shutoff' } }],
    ['one whose host is away', { ...vmEntry, vm: { ...vmEntry.vm!, stale: true } }],
    ['a stopped container', { ...containerEntry, workspace: { ...containerEntry.workspace!, condition: 'stopped' } }],
    [
      'a container of somebody else',
      { ...containerEntry, workspace: { ...containerEntry.workspace!, canViewScreen: false } }
    ],
    ['a remote desktop', remoteEntry]
  ] satisfies [string, RecentApp][])('keeps the plain hint for %s', (_label, app) => {
    vi.mocked(getBff).mockReset()
    show(<Entry app={app} />)
    const link = screen.getByRole('link', { name: app.name })
    fireEvent.focus(link)
    expect(link).toHaveAttribute('title', app.name)
    expect(getBff).not.toHaveBeenCalled()
  })
})

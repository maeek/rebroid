// @vitest-environment jsdom

import type { ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useRecentMachineActions } from '@/shared/machine-actions/recent/use-recent-machine-actions'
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

describe('recent app context menu', () => {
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
    target: {
      id: 'desktop-1',
      name: 'Office PC',
      protocol: 'rdp',
      connectsFrom: { hostId: 'local', name: null, state: 'ready' }
    } as RemoteDesktop,
    abilities: remoteDesktopAbilities({}, true)
  }
}

describe('recent machines that are no devices', () => {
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

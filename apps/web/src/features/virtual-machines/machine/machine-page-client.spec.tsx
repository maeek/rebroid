// @vitest-environment jsdom

import { useEffect } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubViewport } from '@/shared/testing/viewport'
import { previewAccounts, previewDetail } from '../admin/raw-machines-preview'
import { MachinePageClient, type MachinePageProps } from './machine-page-client'
import { machineViewsFor } from './machine-views'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn(),
  toastFailure: vi.fn()
}))
vi.mock('next/navigation', () => ({
  usePathname: vi.fn(() => '/machines/vm/local/x'),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/shared/model/recent-apps/recent-apps', async importOriginal => ({
  ...(await importOriginal<typeof import('@/shared/model/recent-apps/recent-apps')>()),
  rememberRecentApp: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/adoption-actions', () => ({
  adoptVirtualMachineAction: vi.fn(),
  assignVirtualMachineOwnerAction: vi.fn(),
  releaseVirtualMachineAction: vi.fn()
}))
vi.mock('@/lib/http/force-off-virtual-machine', () => ({ forceOffVirtualMachine: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/machine-actions', () => ({
  startVirtualMachineAction: vi.fn(),
  startVirtualMachinesAction: vi.fn(),
  resumeVirtualMachineAction: vi.fn(),
  shutdownVirtualMachineAction: vi.fn(),
  shutdownVirtualMachinesAction: vi.fn(),
  pauseVirtualMachineAction: vi.fn(),
  rebootVirtualMachineAction: vi.fn(),
  resetVirtualMachineAction: vi.fn(),
  setVirtualMachineAutostartAction: vi.fn(),
  updateVirtualMachineDetailsAction: vi.fn(),
  setUpVirtualMachineConsoleAction: vi.fn(),
  takeVirtualMachineClipboardAction: vi.fn(),
  setVirtualMachineKeyboardLayoutAction: vi.fn()
}))
// The player has its own specs; here it only has to be on the page.
const consoleMounted = vi.hoisted(() => vi.fn())
vi.mock('../console/vm-console', () => ({
  VmConsole: ({ fullPageHref, workflowsHref }: { fullPageHref?: string; workflowsHref?: string }) => {
    useEffect(() => consoleMounted(), [])
    return (
      <div
        data-testid='console'
        data-full-page={fullPageHref}
        data-workflows={workflowsHref}
      />
    )
  }
}))

// The editor would go on loading its thousand modules after the test, and hold up the files that follow.
vi.mock('@/lib/monaco/load-monaco', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/monaco/load-monaco')>()),
  loadMonaco: () => new Promise(() => undefined)
}))
vi.mock('../console/connections-section', () => ({ ConnectionsSection: () => <div data-testid='connections' /> }))

const { hostId, uuid } = previewDetail.machine

const admin = virtualMachineAbilities({}, true)
const backendReader = virtualMachineAbilities(
  { 'virtual-machines:view': true, 'virtual-machines:view-backend-details': true },
  false
)

const renderPage = (props: Partial<MachinePageProps> & { abilities?: VirtualMachineAbilities } = {}) => {
  const abilities = props.abilities ?? admin
  return render(
    <MachinePageClient
      detail={previewDetail}
      abilities={abilities}
      views={machineViewsFor(abilities, abilities === admin, false)}
      view='overview'
      isAdmin={abilities === admin}
      viewerUserId='ada'
      accounts={previewAccounts}
      {...props}
    />,
    { wrapper: QueryClientWrapper }
  )
}

// On a phone the console waits until its pane is opened.
beforeEach(() => stubViewport('desktop'))

describe('Console tab', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows readiness without setup or layout controls to an account that may only open the console', () => {
    const abilities = virtualMachineAbilities(
      { 'virtual-machines:view': true, 'virtual-machines:open-console': true },
      false
    )
    renderPage({
      view: 'console',
      abilities,
      detail: {
        ...previewDetail,
        console: { ...previewDetail.console, vnc: { state: 'setup-required', reason: 'no-vnc', hasPassword: null } }
      }
    })
    expect(screen.getByRole('region', { name: 'Capabilities' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Set up console' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Keyboard layout' })).toBeNull()
  })
})

describe('Devices and XML tabs', () => {
  it('lists disks, interfaces and graphics as one grouped list on the devices tab', () => {
    renderPage({ view: 'hardware', isAdmin: false, abilities: backendReader })
    for (const group of ['Disks', 'Network interfaces', 'Graphics']) {
      expect(screen.getByRole('list', { name: group })).toBeVisible()
    }
    expect(screen.getByText('vda')).toBeVisible()
    expect(screen.getByText('52:54:00:ab:cd:ef')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Copy vda' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Hardware' })).toBeNull()
  })

  it('shows legacy XML for a read-only account', () => {
    renderPage({
      view: 'xml',
      abilities: backendReader,
      xml: { xml: { host: previewDetail.host, xml: '<domain><name>build</name></domain>' } }
    })
    expect(screen.getByRole('group', { name: 'Domain XML editor' })).toHaveTextContent('<name>build</name>')
  })
})

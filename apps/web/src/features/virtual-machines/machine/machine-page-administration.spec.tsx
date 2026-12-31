// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { virtualMachineViews } from '@/shared/model/machines/virtual-machine-links'
import { rememberRecentApp } from '@/shared/model/recent-apps/recent-apps'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubViewport } from '@/shared/testing/viewport'
import { previewAccounts, previewDetail, previewList } from '../admin/raw-machines-preview'
import { MachinePageClient, type MachinePageProps } from './machine-page-client'
import type { RawMachineXml } from '../admin/raw-machine-model'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

vi.mock('@/shared/model/recent-apps/recent-apps', async importOriginal => ({
  ...(await importOriginal<typeof import('@/shared/model/recent-apps/recent-apps')>()),
  rememberRecentApp: vi.fn()
}))
vi.mock('../console/vm-docked-console', () => ({
  VmDockedConsole: () => <div data-testid='admin-console' />
}))

vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn(),
  toastFailure: vi.fn()
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/machines/vm/local/x',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('./devices/preview-definition', () => ({ previewDefinition: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/adoption-actions', () => ({
  adoptVirtualMachineAction: vi.fn(),
  assignVirtualMachineOwnerAction: vi.fn(),
  releaseVirtualMachineAction: vi.fn()
}))
vi.mock('@/lib/http/force-off-virtual-machine', () => ({ forceOffVirtualMachine: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/actions/machine-actions', () => ({
  startVirtualMachineAction: vi.fn(),
  startVirtualMachinesAction: vi.fn(),
  updateVirtualMachineDefinitionAction: vi.fn(),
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

vi.mock('@/shared/ui/xml-editor', () => ({
  XmlEditor: ({
    value,
    label,
    onChange,
    onCursorOffsetChange,
    highlight
  }: Parameters<typeof import('@/shared/ui/xml-editor').XmlEditor>[0]) => (
    <div
      role='group'
      aria-label={`${label} editor`}
      data-highlight={JSON.stringify(highlight?.ranges)}
      data-jump={highlight?.request}
    >
      {onChange ? (
        <textarea
          aria-label={label}
          value={value}
          onChange={event => onChange(event.target.value)}
          onClick={event => onCursorOffsetChange?.(event.currentTarget.selectionStart)}
        />
      ) : (
        <pre>{value}</pre>
      )}
    </div>
  )
}))

vi.mock('./devices/definition-xml-diff', () => ({
  DefinitionXmlDiff: ({ before, after }: { before: string; after: string }) => (
    <div
      role='group'
      aria-label='XML comparison'
      data-before={before}
      data-after={after}
    />
  )
}))

vi.mock('./devices/use-machine-definition', () => ({
  machineDefinitionQueryKey: (hostId: string, uuid: string) => ['virtual-machines', 'definition', hostId, uuid],
  useMachineDefinition: () => ({
    data: {
      revision: 'r1',
      running: false,
      persistent: true,
      resources: { vcpus: 4, memoryMiB: 8192 },
      devices: [
        {
          id: 'disk:vda',
          kind: 'disk',
          summary: 'vda',
          xml: '<disk/>',
          fields: {
            device: 'disk',
            target: 'vda',
            bus: 'virtio',
            format: 'qcow2',
            sourceType: 'file',
            file: '/var/lib/libvirt/images/build-ubuntu.qcow2',
            pool: null,
            volume: null,
            readOnly: false
          }
        },
        {
          id: 'interface:52:54:00:ab:cd:ef',
          kind: 'interface',
          summary: 'net',
          xml: '<interface/>',
          fields: { mac: '52:54:00:ab:cd:ef', sourceType: 'network', network: 'default', bridge: null, model: 'virtio' }
        }
      ]
    },
    isError: false,
    isFetching: false,
    refetch: vi.fn()
  })
}))

const xml: RawMachineXml = {
  xml: { host: previewList.hosts[0], xml: "<domain type='kvm'><name>build-ubuntu</name></domain>" }
}

/** The machine page as an administrator who does not own the machine sees it. */
const AdministratorPage = (props: Partial<MachinePageProps>) => (
  <MachinePageClient
    detail={previewDetail}
    abilities={virtualMachineAbilities({}, true)}
    views={virtualMachineViews}
    view='overview'
    isAdmin
    viewerUserId='root'
    accounts={previewAccounts}
    {...props}
  />
)

const renderPage = (detail: VirtualMachineDetailRead = previewDetail, pageXml: RawMachineXml = xml) =>
  render(
    <AdministratorPage
      detail={detail}
      xml={pageXml}
    />,
    { wrapper: QueryClientWrapper }
  )

describe('machine page for an administrator', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    stubViewport('desktop')
  })

  it("leaves someone else's console closed until it is opened, and keeps the machine out of the recent ones", () => {
    const view = renderPage()
    expect(screen.queryByTestId('admin-console')).toBeNull()
    // The phone pane and the desktop notice both say it; CSS shows one of them.
    expect(screen.getAllByText('Console closed')).toHaveLength(2)
    expect(rememberRecentApp).not.toHaveBeenCalled()
    fireEvent.click(screen.getAllByRole('button', { name: 'Open console' })[0])
    expect(screen.getByTestId('admin-console')).toBeInTheDocument()
    expect(rememberRecentApp).toHaveBeenCalledTimes(1)
    // It stays open while the sections change.
    view.rerender(<AdministratorPage view='hardware' />)
    expect(screen.getByTestId('admin-console')).toBeInTheDocument()
  })
})

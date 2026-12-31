import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { importVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { actionError, ActionResultError } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { ShellUserProvider } from '@/shared/model/shell-user-context'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { machineSummary, virtualMachineHostStatus } from '@/test/orchestrator-fixtures'
import { ImportMachinePage } from './import-machine-page'
import { machineImportDrafts } from './machine-xml-file'
import type { NewMachineHosts } from '../provisioning/use-machine-host'
import type { VirtualMachineImportPlan } from '@/shared/contracts/virtual-machines'

const push = vi.fn()
vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/machines/new/vm/import',
  useRouter: () => ({ push, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/provisioning-actions', () => ({
  importVirtualMachineAction: vi.fn()
}))
vi.mock('@/lib/http/bff', () => ({ sendBff: vi.fn(), getBff: vi.fn() }))
vi.mock('@/shared/ui/xml-editor', () => ({
  XmlEditor: ({ value, label, onChange }: { value: string; label: string; onChange: (value: string) => void }) => (
    <textarea
      aria-label={label}
      value={value}
      onChange={event => onChange(event.target.value)}
    />
  )
}))

const xml = '<domain type="kvm"><name>web</name></domain>'
const host = virtualMachineHostStatus()
const hosts: NewMachineHosts = { value: { ok: true, data: [{ id: 'lab-1', name: 'Lab', connected: true }] } }
const accounts = [
  { id: 'admin', name: 'Ada', username: 'ada', canOwn: true },
  { id: 'user', name: 'Grace', username: 'grace', canOwn: true }
]

const plan = (overrides: Partial<VirtualMachineImportPlan> = {}): VirtualMachineImportPlan => ({
  host,
  name: 'web',
  displayName: null,
  nameTaken: false,
  arch: 'x86_64',
  machineType: 'pc-q35-9.0',
  osId: 'http://ubuntu.com/ubuntu/24.04',
  vcpus: 2,
  memoryBytes: 4 * 1024 ** 3,
  firmware: { type: 'uefi', secureBoot: false },
  tpm: false,
  disks: [{ target: 'vda', device: 'disk', source: '/srv/images/web.qcow2', presence: 'found', usedBy: [] }],
  interfaces: [
    {
      mac: '52:54:00:ab:cd:ef',
      model: 'virtio',
      attachment: { kind: 'network', network: 'default' },
      presence: 'found'
    }
  ],
  reach: [],
  changes: [],
  warnings: [],
  ...overrides
})
const passthrough: VirtualMachineImportPlan['reach'][number] = {
  kind: 'host_device',
  part: 'devices/hostdev',
  value: '0000:01:00.0',
  device: { presence: 'found', name: 'NVIDIA GA104' }
}
const missingDisk: VirtualMachineImportPlan['disks'][number] = {
  target: 'vdb',
  device: 'disk',
  source: '/srv/images/data.qcow2',
  presence: 'missing',
  usedBy: []
}

const answer = (value: VirtualMachineImportPlan) => vi.mocked(sendBff).mockResolvedValue(value)
const open = (from: NewMachineHosts = hosts) =>
  render(
    <ShellUserProvider user={{ id: 'admin', name: 'Ada', avatarDataUrl: null, isPlatformAdmin: true }}>
      <FeatureFlagsProvider>
        <ImportMachinePage
          hosts={from}
          importKey={machineImportDrafts.store({ fileName: 'web.xml', text: xml })}
        />
      </FeatureFlagsProvider>
    </ShellUserProvider>,
    { wrapper: QueryClientWrapper }
  )
const summary = () => within(screen.getByRole('complementary', { name: 'Summary' }))
const createButton = () => summary().getByRole('button', { name: 'Create machine' })
const ready = () => waitFor(() => expect(createButton()).toBeEnabled())

beforeEach(() => {
  vi.mocked(getBff).mockResolvedValue(accounts)
  vi.mocked(importVirtualMachineAction).mockResolvedValue({
    ok: true,
    data: { host, machine: machineSummary({ name: 'web' }), incomplete: [] }
  } as never)
})

describe('importing a virtual machine', () => {
  it('plans the file on the chosen host and creates the machine off, under the name in the file', async () => {
    answer(plan())
    open()
    await ready()
    expect(sendBff).toHaveBeenCalledExactlyOnceWith(
      '/api/bff/virtual-machines/hosts/lab-1/machines/import/plan',
      { xml },
      'POST',
      expect.any(AbortSignal)
    )
    expect(screen.getByRole('textbox', { name: 'Name on the host' })).toHaveValue('web')
    expect(summary().getAllByText('ubuntu 24.04')[0]).toBeInTheDocument()

    fireEvent.click(createButton())
    await waitFor(() => expect(push).toHaveBeenCalledOnce())
    expect(importVirtualMachineAction).toHaveBeenCalledExactlyOnceWith({
      hostId: 'lab-1',
      machine: {
        xml,
        name: 'web',
        displayName: null,
        color: null,
        ownerUserId: undefined,
        start: false
      }
    })
  })

  it('creates a machine whose disk is missing, but does not start it', async () => {
    answer(plan({ disks: [missingDisk] }))
    open()
    await ready()
    const parts = within(screen.getByRole('region', { name: 'Disks and network' }))
    expect(parts.getByText('Not on this host')).toBeVisible()
    const start = summary().getAllByRole('switch', { name: 'Start after creating' })[0]
    expect(start).toHaveAttribute('aria-disabled', 'true')
    expect(summary().getAllByText('Something it needs is not on this host yet.')[0]).toBeInTheDocument()

    fireEvent.click(start)
    fireEvent.click(createButton())
    await waitFor(() => expect(importVirtualMachineAction).toHaveBeenCalledOnce())
    expect(vi.mocked(importVirtualMachineAction).mock.lastCall?.[0]).toMatchObject({ machine: { start: false } })
  })

  it('names the machine that has the same disk', async () => {
    answer(plan({ disks: [{ ...missingDisk, presence: 'found', usedBy: ['db-01'] }] }))
    open()
    await ready()
    expect(screen.getByText(/db-01 uses it too/)).toBeVisible()
  })

  it('asks once more before a file with parts that reach into the host, and names another owner', async () => {
    answer(plan({ reach: [passthrough] }))
    open()
    await ready()
    expect(screen.getByRole('region', { name: 'Reaches into the host' })).toHaveTextContent('NVIDIA GA104')

    fireEvent.click(createButton())
    const dialog = within(await screen.findByRole('dialog', { name: 'Give web access to the host?' }))
    expect(dialog.getByText('0000:01:00.0')).toBeVisible()
    expect(dialog.queryByText(/will own the machine/)).toBeNull()
    expect(importVirtualMachineAction).not.toHaveBeenCalled()

    fireEvent.click(dialog.getByRole('button', { name: 'Create machine' }))
    await waitFor(() => expect(importVirtualMachineAction).toHaveBeenCalledOnce())
  })

  it('keeps what a later release of the orchestrator adds readable', async () => {
    answer(
      plan({
        reach: [{ ...passthrough, kind: 'teleport' as never, device: null }],
        warnings: [{ code: 'moon_phase' as never, value: 'full', limit: null }],
        changes: [{ code: 'mood' as never, from: 'a', to: 'b', holder: null }]
      })
    )
    open()
    await ready()
    expect(screen.getByText('Unknown to Rebroid')).toBeVisible()
    expect(screen.getByText('Warning: moon_phase')).toBeVisible()
    expect(screen.getByText('Changed: mood')).toBeVisible()
  })

  it('waits for another name while the host has a machine with this one', async () => {
    answer(plan({ nameTaken: true }))
    open()
    expect(await screen.findByText('The host already has a machine with this name.')).toBeVisible()
    expect(createButton()).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: 'Name on the host' }), { target: { value: 'web-2' } })
    expect(createButton()).toBeEnabled()
  })

  it('plans the edited text again', async () => {
    answer(plan())
    open()
    await ready()
    fireEvent.click(summary().getAllByRole('button', { name: 'Edit XML' })[0])
    const edited = xml.replace('web', 'web-3')
    fireEvent.change(await screen.findByRole('textbox', { name: 'Domain XML' }), { target: { value: edited } })
    answer(plan({ name: 'web-3' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Name on the host', hidden: true })).toHaveValue('web-3')
    )
    expect(vi.mocked(sendBff).mock.lastCall?.[1]).toEqual({ xml: edited })
  })

  it('plans the file again for another host and keeps what was typed', async () => {
    answer(plan())
    open({
      value: {
        ok: true,
        data: [
          { id: 'lab-1', name: 'Lab', connected: true },
          { id: 'lab-2', name: 'Attic', connected: true }
        ]
      }
    })
    await ready()
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Web server' } })

    answer(plan({ host: virtualMachineHostStatus({ hostId: 'lab-2', name: 'Attic' }), disks: [missingDisk] }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Agent' }))
    const option = await screen.findByRole('option', { name: 'Attic' })
    fireEvent.pointerDown(option, { pointerType: 'mouse' })
    fireEvent.click(option)
    expect(await screen.findByText('Not on this host')).toBeVisible()
    expect(vi.mocked(sendBff).mock.lastCall?.[0]).toBe('/api/bff/virtual-machines/hosts/lab-2/machines/import/plan')
    fireEvent.click(createButton())
    await waitFor(() => expect(importVirtualMachineAction).toHaveBeenCalledOnce())
    expect(vi.mocked(importVirtualMachineAction).mock.lastCall?.[0]).toMatchObject({
      hostId: 'lab-2',
      machine: { name: 'web', displayName: 'Web server' }
    })
  })

  it('leaves editing the XML as the way out when the file cannot be planned', async () => {
    vi.mocked(sendBff).mockRejectedValue(new ActionResultError({ code: 'conflict', message: 'x', requestId: 'r-1' }))
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent('The file could not be checked against the host')
    expect(createButton()).toBeDisabled()
    expect(screen.getAllByRole('button', { name: 'Edit XML' })[0]).toBeEnabled()
  })

  it('says so when the host refuses the machine, and stays', async () => {
    answer(plan())
    vi.mocked(importVirtualMachineAction).mockResolvedValue(actionError({ code: 'conflict', message: 'x' }) as never)
    open()
    await ready()
    fireEvent.click(createButton())
    await waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ title: 'Could not create the machine', variant: 'danger' })
      )
    )
    expect(push).not.toHaveBeenCalled()
  })
})

describe('importing a virtual machine without a handed-over file', () => {
  it('asks for one, also when the one of the Machines page is gone', async () => {
    render(
      <ImportMachinePage
        hosts={hosts}
        importKey='gone'
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(await screen.findByRole('heading', { name: 'Choose a domain XML' })).toBeVisible()
    expect(toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ variant: 'warning' }))

    answer(plan())
    fireEvent.change(screen.getByLabelText('Domain XML file'), { target: { files: [new File([xml], 'web.xml')] } })
    await ready()
  })

  it('says why there is no host instead', () => {
    render(<ImportMachinePage hosts={{ value: { ok: true, data: [] } }} />, { wrapper: QueryClientWrapper })
    expect(screen.getByText(/There is no agent yet/)).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Choose a domain XML' })).toBeNull()
  })
})

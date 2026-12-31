import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { importVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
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
})

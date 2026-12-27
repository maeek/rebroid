// @vitest-environment jsdom

import type { ComponentProps } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateVirtualMachineDefinitionAction } from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { MachineDefinitionEditor } from './machine-definition-editor'

vi.mock('@/server/orchestrator/virtual-machines/actions/machine-actions', () => ({
  discardVirtualMachinePendingChangesAction: vi.fn(),
  updateVirtualMachineDefinitionAction: vi.fn()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/machine-tuning-storage-actions', () => ({}))
vi.mock('@/server/orchestrator/virtual-machines/actions/storage-pool-actions', () => ({}))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({}), usePathname: () => '/' }))
vi.mock('../use-machine-insights', () => ({
  machineInsightsQueryKey: () => ['insights'],
  useMachineCompatibility: () => ({}),
  usePendingChanges: () => ({})
}))
vi.mock('../storage/disk-storage-panel', () => ({ DiskStoragePanel: () => null }))
vi.mock('@/shared/ui/xml-editor', () => ({
  XmlEditor: ({ value, label, onChange }: { value: string; label: string; onChange?: (value: string) => void }) => (
    <textarea
      aria-label={label}
      value={value}
      onChange={event => onChange?.(event.target.value)}
    />
  )
}))
vi.mock('../tuning/use-machine-tuning', () => {
  const pair = <T,>(value: T) => ({ live: value, config: value })
  const data = {
    running: true,
    persistent: true,
    host: { cpuCount: 1, onlineCpus: [0], numaCells: [], hugePages: null },
    vcpus: pair({ current: 1, maximum: 1 }),
    vcpuPins: pair([]),
    vcpuPlacement: [],
    emulatorPin: pair([]),
    iothreads: pair([]),
    scheduler: null,
    memoryLimits: pair({}),
    balloon: pair(null),
    memoryStatsPeriod: pair(5),
    numa: pair(null),
    interfaces: [
      { mac: '52:54:00:00:00:0A', target: 'vnet0', bandwidth: pair({ inbound: { average: 10, peak: 0, burst: 0 } }) }
    ],
    disks: [],
    lifecycle: pair(null)
  }
  return { machineTuningQueryKey: () => ['tuning'], useMachineTuning: () => ({ data }) }
})

let definition = {
  revision: 'a'.repeat(64),
  persistent: true,
  running: true,
  resources: { vcpus: 2, memoryMiB: 2048 },
  devices: [
    {
      id: 'disk:vda',
      kind: 'disk',
      summary: 'vda',
      fields: { device: 'disk', target: 'vda', bus: 'virtio', format: 'qcow2', sourceType: 'file', file: '/a.qcow2' },
      xml: '<disk/>'
    },
    {
      id: 'interface:52:54:00:00:00:0a',
      kind: 'interface',
      summary: 'default',
      fields: { mac: '52:54:00:00:00:0a', model: 'virtio', sourceType: 'network', network: 'default' },
      xml: '<interface/>'
    }
  ]
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const data = url.endsWith('/preview') ? { xml: '<domain/>', definition } : definition
      return Promise.resolve(Response.json(url.endsWith('/resources') ? null : actionOk(data)))
    })
  )
})
afterEach(() => vi.unstubAllGlobals())

const open = async (props: Partial<ComponentProps<typeof MachineDefinitionEditor>> = {}) => {
  render(
    <MachineDefinitionEditor
      allowXml
      hostId='lab-1'
      uuid='u'
      host={{ available: true, stale: false } as never}
      {...props}
    />,
    { wrapper: QueryClientWrapper }
  )
  await screen.findAllByRole('heading', { level: 2 })
}
const press = (name: string | RegExp) => fireEvent.click(screen.getAllByRole('button', { name })[0])
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })
const review = () => screen.getByRole('button', { name: 'Review changes' })

describe('the save bar', () => {
  it('says that a change waits for the next start only when one does', async () => {
    await open()
    press(/^Memory/)
    type(screen.getByRole('spinbutton', { name: 'Memory statistics' }), '7')
    expect(screen.getByText('1 unsaved change')).toBeInTheDocument()
    expect(screen.queryByText('· Applies at next start')).not.toBeInTheDocument()
    type(screen.getByRole('spinbutton', { name: 'Memory' }), '3')
    expect(screen.getByText('· Applies at next start')).toBeInTheDocument()
  })

  it('keeps a tuning value out of its range from being reviewed', async () => {
    await open()
    press(/^Memory/)
    type(screen.getByRole('spinbutton', { name: 'Memory statistics' }), '7')
    expect(review()).toBeEnabled()
    type(screen.getByRole('spinbutton', { name: 'Memory statistics' }), '-1')
    expect(review()).toBeDisabled()
  })
})

describe('a tuning value out of its range', () => {
  const attention = (name: string) => within(screen.getByRole('button', { name })).queryByText('Needs attention')
  const nic = '52:54:00:00:00:0a'
  const elsewhere = 'Invalid values in: '

  it('is shown on its panel and named on every other page', async () => {
    await open()
    press(/^Memory/)
    type(screen.getByRole('spinbutton', { name: 'Memory statistics' }), '-1')
    expect(within(screen.getByRole('button', { name: /^Memory/ })).getByText('Needs attention')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /^Processor/ })).queryByText('Needs attention')).toBeNull()
    expect(screen.queryByText(new RegExp(elsewhere))).not.toBeInTheDocument()
    press(/vda/)
    expect(screen.getByRole('alert')).toHaveTextContent(`${elsewhere}Memory`)
    press(/^Memory/)
    type(screen.getByRole('spinbutton', { name: 'Memory statistics' }), '7')
    expect(screen.queryByText('Needs attention')).not.toBeInTheDocument()
    press(/vda/)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('is shown on the network card it belongs to', async () => {
    await open()
    press(nic)
    type(screen.getByRole('spinbutton', { name: 'Inbound: Average' }), '0')
    expect(attention(nic)).toBeInTheDocument()
    expect(attention('vda')).not.toBeInTheDocument()
    expect(screen.queryByText(new RegExp(elsewhere))).not.toBeInTheDocument()
    press('vda')
    expect(screen.getByRole('alert')).toHaveTextContent(`${elsewhere}${nic}`)
    press(nic)
    press('Remove')
    expect(screen.getByRole('alert')).toHaveTextContent(`${elsewhere}${nic}`)
  })

  it('is named in the XML of the domain', async () => {
    await open()
    press(/^Memory/)
    type(screen.getByRole('spinbutton', { name: 'Memory statistics' }), '-1')
    press('Domain XML')
    await screen.findByRole('textbox', { name: 'Domain XML' })
    expect(screen.getByRole('alert')).toHaveTextContent(`${elsewhere}Memory`)
    expect(review()).toBeDisabled()
  })
})

it('refuses a path that is too long at its field', async () => {
  await open()
  press(/vda/)
  const path = screen.getByDisplayValue('/a.qcow2')
  type(path, `/${'a'.repeat(4096)}`)
  expect(path).toBeInvalid()
  expect(screen.getByText('Too long.')).toBeInTheDocument()
  expect(review()).toBeDisabled()
  type(path, `/${'a'.repeat(4095)}`)
  expect(review()).toBeEnabled()
})

it.each([
  ['a', 1_048_576],
  ['ł', 700_000]
])('refuses an XML of the domain that is too large: %s', async (letter, length) => {
  await open({ initialDomainXml: true })
  const xml = await screen.findByRole('textbox', { name: 'Domain XML' })
  type(xml, `<domain>${letter.repeat(length)}</domain>`)
  expect(screen.getByRole('alert')).toHaveTextContent('The XML is too large.')
  expect(review()).toBeDisabled()
  type(xml, '<domain>a</domain>')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(review()).toBeEnabled()
})

it('reviews disk limits in the unit they are entered in', async () => {
  await open()
  press(/vda/)
  type(screen.getByRole('spinbutton', { name: 'Read throughput' }), '12.5')
  type(screen.getByRole('spinbutton', { name: 'Write operations' }), '500')
  fireEvent.click(review())
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('12.5 MiB/s')).toBeInTheDocument()
  expect(within(dialog).getByText('500 IOPS')).toBeInTheDocument()
})

it('says that reloading after a conflict discards the edits, and does', async () => {
  vi.mocked(updateVirtualMachineDefinitionAction).mockResolvedValue(actionError({ code: 'conflict', message: 'x' }))
  await open()
  press(/^Memory/)
  type(screen.getByRole('spinbutton', { name: 'Memory' }), '3')
  fireEvent.click(review())
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^(Apply|Save)/ }))
  expect(await screen.findByText(/discard your unsaved edits/)).toBeInTheDocument()
  definition = { ...definition, revision: 'b'.repeat(64) }
  press('Reload')
  await vi.waitFor(() => expect(screen.queryByText(/unsaved change/)).not.toBeInTheDocument())
})

// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import {
  createVirtualMachineAction,
  saveVirtualMachineTemplateAction
} from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { actionError } from '@/shared/actions/action-result'
import { GridViewsProvider } from '@/shared/model/settings/grid-views-context'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { NewMachineLoading, NewMachinePage } from './new-machine-page'
import { initialDraft, recipeOf } from './recipe-draft'
import { RegistryTemplatesLoading } from './registry-templates-page'
import { TemplateEditorPage } from './template-editor-page'
import { useCreationOptions } from './use-creation-options'
import type { NewMachineHost, NewMachineHosts } from './use-machine-host'
import type { VirtualMachineCreationOptions, VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'
import type { PageRead } from '@/shared/model/streamed'

const push = vi.fn()
const refresh = vi.fn()
vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/machines/new/vm/custom',
  useRouter: () => ({ push, refresh }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/provisioning-actions', () => ({
  createVirtualMachineAction: vi.fn(),
  saveVirtualMachineTemplateAction: vi.fn()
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
vi.mock('./use-creation-options', () => ({ useCreationOptions: vi.fn(), useRefreshCreationOptions: () => vi.fn() }))

const hostId = '404972a3-446b-490a-8b79-d650ba905f1c'
const hosts: NewMachineHosts = { value: { ok: true, data: [{ id: hostId, name: 'asus', connected: true }] } }
const gib = 1024 ** 3

const options = {
  host: { id: hostId, name: 'asus' },
  capabilities: {
    cpuCount: 8,
    maxVcpus: 8,
    memoryMib: 32_768,
    cpuModes: ['host-model'],
    firmware: { uefi: true, secureBoot: true },
    diskBuses: ['virtio'],
    videoModels: ['virtio'],
    nicModels: ['virtio'],
    tpm: true,
    sound: true
  },
  presets: [
    {
      id: 'ubuntu',
      family: 'linux',
      icon: 'ubuntu',
      minimum: { memoryMib: 1024 },
      defaults: {
        vcpus: 2,
        memoryMib: 4096,
        diskGib: 25,
        firmware: 'uefi',
        tpm: false,
        diskBus: 'virtio',
        nicModel: 'virtio',
        video: 'virtio',
        clock: 'utc',
        hyperv: false,
        guestAgent: true,
        sound: false
      }
    }
  ],
  pools: [{ uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01', name: 'default', availableBytes: 200 * gib }],
  volumes: [],
  networks: [{ name: 'default', state: 'active', autostart: true, ipRanges: [], bridge: 'virbr0', forward: 'nat' }]
} as unknown as VirtualMachineCreationOptions

const offer = (data: VirtualMachineCreationOptions) =>
  vi.mocked(useCreationOptions).mockReturnValue({ data, isPending: false, isError: false } as never)

afterEach(() => {
  vi.clearAllMocks()
})

describe('a new virtual machine', () => {
  const open = () => render(<NewMachinePage hosts={hosts} />, { wrapper: QueryClientWrapper })
  const summary = () => within(screen.getByRole('complementary', { name: 'Summary' }))

  it('says what will be created beside the button, and starts over from a blank form', () => {
    offer(options)
    open()
    expect(summary().getByRole('status')).toHaveTextContent('2 vCPUs · 4 GiB · 25 GiB new disk')
    expect(summary().queryByRole('button', { name: 'Discard' })).toBeNull()

    const name = screen.getByRole('textbox', { name: 'Name' })
    fireEvent.change(name, { target: { value: 'Build server' } })
    fireEvent.click(summary().getByRole('button', { name: 'Discard' }))
    expect(name).toHaveValue('')
  })

  it('names the next step while something keeps it from being created', () => {
    offer({ ...options, pools: [] })
    open()
    expect(summary().getByRole('status')).toHaveTextContent('no running storage')
    expect(summary().getByRole('button', { name: 'Create machine' })).toBeDisabled()
  })

  it('shows the kept value again after an emptied or rounded number', () => {
    offer(options)
    open()
    fireEvent.click(screen.getByRole('radio', { name: 'Custom' }))
    const cpus = screen.getAllByRole('spinbutton')[0]
    fireEvent.change(cpus, { target: { value: '' } })
    expect(cpus).toHaveValue(null)
    fireEvent.blur(cpus)
    expect(cpus).toHaveValue(2)
    fireEvent.change(cpus, { target: { value: '2.4' } })
    fireEvent.blur(cpus)
    expect(cpus).toHaveValue(2)
  })

  it('says so when the host refuses the machine', async () => {
    offer(options)
    vi.mocked(createVirtualMachineAction).mockResolvedValue(actionError({ code: 'conflict', message: 'x' }) as never)
    open()
    fireEvent.click(summary().getByRole('button', { name: 'Create machine' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ title: 'Could not create the machine', variant: 'danger' })
      )
    )
    expect(push).not.toHaveBeenCalled()
  })
})

describe('a new virtual machine whose agent has not answered', () => {
  const waiting = () =>
    vi.mocked(useCreationOptions).mockReturnValue({ data: undefined, isPending: true, isError: false } as never)
  const summary = () => within(screen.getByRole('complementary', { name: 'Summary' }))

  it('takes a name at once and keeps it when the hardware comes', async () => {
    waiting()
    const late = Promise.withResolvers<PageRead<readonly NewMachineHost[]>>()
    render(<NewMachinePage hosts={{ pending: late.promise }} />, { wrapper: QueryClientWrapper })
    const name = screen.getByRole('textbox', { name: 'Name' })
    fireEvent.change(name, { target: { value: 'Build server' } })
    expect(summary().getByRole('button', { name: 'Create machine' })).toBeDisabled()
    expect(summary().getByRole('status')).toHaveTextContent('Reading what the agent offers…')

    offer(options)
    await act(async () => late.resolve({ ok: true, data: [{ id: hostId, name: 'asus', connected: true }] }))
    await waitFor(() => expect(summary().getByRole('status')).toHaveTextContent(/2 vCPUs · 4 GiB/))
    expect(screen.getByRole('textbox', { name: 'Name' })).toBe(name)
    expect(name).toHaveValue('Build server')
    expect(summary().getByRole('button', { name: 'Create machine' })).toBeEnabled()
  })

  it('shows the sections of the form with nothing to choose while the page loads', () => {
    waiting()
    render(<NewMachineLoading />, { wrapper: QueryClientWrapper })
    expect(screen.getByRole('heading', { name: 'Custom virtual machine' })).toBeVisible()
    // Only the colors of the icon, which need no agent.
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Create machine' })).toBeDisabled()
  })

  it('says so when the agents could not be read, and when there is none', () => {
    waiting()
    const { unmount } = render(
      <NewMachinePage hosts={{ value: { ok: false, failure: { kind: 'unavailable', requestId: 'r-9' } } }} />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByText('The agents could not be read.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refresh).toHaveBeenCalledOnce()
    unmount()

    render(<NewMachinePage hosts={{ value: { ok: true, data: [] } }} />, { wrapper: QueryClientWrapper })
    expect(screen.getByText(/There is no agent yet/)).toBeVisible()
  })
})

describe('the XML of a new machine', () => {
  const openXml = async () => {
    offer(options)
    vi.mocked(sendBff).mockResolvedValue({ xml: '<domain/>' })
    render(<NewMachinePage hosts={hosts} />, { wrapper: QueryClientWrapper })
    fireEvent.click(screen.getByRole('button', { name: 'Review XML' }))
    return screen.findByRole('textbox', { name: 'Domain XML' })
  }
  const create = () => screen.getByRole('button', { name: 'Create from XML' })

  it('names what keeps an edited XML from being created', async () => {
    const editor = await openXml()
    fireEvent.change(editor, { target: { value: '' } })
    expect(screen.getByText('The XML is empty.')).toBeVisible()
    expect(create()).toBeDisabled()
    fireEvent.change(editor, { target: { value: 'x'.repeat(1_000_001) } })
    expect(screen.getByText('The XML is longer than 1,000,000 characters.')).toBeVisible()
    expect(create()).toBeDisabled()
    fireEvent.change(editor, { target: { value: '<domain type="kvm"/>' } })
    expect(create()).toBeEnabled()
  })

  it('drops a failure once the XML changes or the dialog closes', async () => {
    vi.mocked(createVirtualMachineAction).mockResolvedValue(actionError({ code: 'conflict', message: 'x' }) as never)
    const editor = await openXml()
    fireEvent.click(create())
    await screen.findByRole('alert')
    expect(toast).not.toHaveBeenCalled()
    fireEvent.change(editor, { target: { value: '<domain type="kvm"/>' } })
    expect(screen.queryByRole('alert')).toBeNull()

    fireEvent.click(create())
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('a machine template', () => {
  const template = {
    id: 'template-1',
    name: 'Ubuntu workstation',
    description: '',
    maxPerUser: 1,
    enabled: true,
    hostId,
    recipe: recipeOf(initialDraft(options), { forTemplate: true })
  } as unknown as VirtualMachineTemplate
  const open = (value: VirtualMachineTemplate | null) =>
    render(
      <TemplateEditorPage
        template={value}
        hosts={hosts}
      />,
      { wrapper: QueryClientWrapper }
    )
  const bar = () => screen.queryByRole('region', { name: 'Unsaved changes' })

  it('saves an edited template from the unsaved-changes bar and stays on the page', async () => {
    offer(options)
    vi.mocked(saveVirtualMachineTemplateAction).mockResolvedValue({ ok: true, data: template, requestId: 'r' } as never)
    open(template)
    expect(bar()).toBeNull()

    const name = screen.getByRole('textbox', { name: /^Name/ })
    fireEvent.change(name, { target: { value: 'Ubuntu desktop' } })
    expect(bar()).toHaveTextContent('1 unsaved change')
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(name).toHaveValue('Ubuntu workstation')

    fireEvent.change(name, { target: { value: 'Ubuntu desktop' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(bar()).toHaveTextContent('Changes saved'))
    expect(saveVirtualMachineTemplateAction).toHaveBeenCalledWith(
      'template-1',
      expect.objectContaining({ name: 'Ubuntu desktop' })
    )
    expect(push).not.toHaveBeenCalled()
  })

  it('counts a size as one change', () => {
    offer(options)
    open(template)
    fireEvent.click(screen.getByRole('radio', { name: 'Large' }))
    expect(bar()).toHaveTextContent('1 unsaved change')
  })

  it('makes a new template from the summary, without a save bar', () => {
    offer(options)
    open(null)
    fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Desk' } })
    expect(bar()).toBeNull()
    expect(screen.getByRole('button', { name: 'Save template' })).toBeEnabled()
  })
})

it('remembers the cards of the templates, also while the page loads', () => {
  const measured = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
  measured.mockReturnValue(new DOMRect(0, 0, 1000, 600))
  render(
    <GridViewsProvider initial={['vm-templates']}>
      <RegistryTemplatesLoading />
    </GridViewsProvider>,
    { wrapper: QueryClientWrapper }
  )
  expect(screen.getByRole('radio', { name: 'Cards' })).toBeChecked()
  measured.mockRestore()
})

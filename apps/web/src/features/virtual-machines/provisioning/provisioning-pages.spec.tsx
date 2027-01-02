// @vitest-environment jsdom

import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  createVirtualMachineAction,
  createVirtualMachineFromTemplateAction,
  saveVirtualMachineTemplateAction
} from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { actionError } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { GridViewsProvider } from '@/shared/model/settings/grid-views-context'
import { ShellUserProvider } from '@/shared/model/shell-user-context'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { NewMachinePage } from './new-machine-page'
import { initialDraft, recipeOf } from './recipe-draft'
import { RegistryTemplatesLoading, RegistryTemplatesPage } from './registry-templates-page'
import { TemplateEditorPage } from './template-editor-page'
import { useCreationOptions } from './use-creation-options'
import { machineTemplatesQueryKey, type MachineTemplatesRead } from './use-machine-templates'
import type { NewMachineHosts } from './use-machine-host'
import type {
  VirtualMachineCreationOptions,
  VirtualMachineTemplate,
  VirtualMachineTemplateList
} from '@/shared/contracts/virtual-machines'
import type { PageRead } from '@/shared/model/streamed'

const push = vi.fn()
const refresh = vi.fn()
vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/machines/new/vm',
  useRouter: () => ({ push, refresh }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/server/orchestrator/virtual-machines/actions/provisioning-actions', () => ({
  createVirtualMachineAction: vi.fn(),
  createVirtualMachineFromTemplateAction: vi.fn(),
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

const lab = {
  id: 'template-1',
  name: 'Lab',
  description: '',
  maxPerUser: 1,
  ownedByCaller: 0,
  enabled: true,
  hostId,
  summary: { osPreset: 'ubuntu', vcpus: 2, memoryMib: 4096, diskSource: 'none', diskBytes: null }
} as unknown as VirtualMachineTemplate
const templates: MachineTemplatesRead = { value: { ok: true, data: { templates: [lab] } } }

describe('a new virtual machine from a template', () => {
  beforeEach(() => void offer(options))
  const wrapperWith = (seen?: VirtualMachineTemplate[]) => {
    const client = new QueryClient()
    if (seen) client.setQueryData(machineTemplatesQueryKey, { templates: seen })
    return ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  }
  const create = () =>
    within(screen.getByRole('complementary', { name: 'Summary' })).getByRole('button', { name: 'Create machine' })

  it('keeps the name while an administrator moves between a template and a machine from scratch', async () => {
    vi.mocked(createVirtualMachineFromTemplateAction).mockResolvedValue(
      actionError({ code: 'conflict', message: 'x' }) as never
    )
    render(
      <NewMachinePage
        hosts={hosts}
        templates={templates}
        administrator
        mayStart
      />,
      { wrapper: wrapperWith() }
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Mine' } })
    expect(screen.getByRole('heading', { name: 'System' })).toBeVisible()
    fireEvent.click(screen.getByRole('radio', { name: 'Lab' }))
    expect(screen.queryByRole('heading', { name: 'System' })).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Mine')
    fireEvent.click(create())
    await waitFor(() =>
      expect(createVirtualMachineFromTemplateAction).toHaveBeenCalledWith({
        templateId: 'template-1',
        machine: { displayName: 'Mine', color: null, start: true }
      })
    )
  })

  it('begins with the first template that is not used up, for an account that has to use one', () => {
    const used = { ...lab, id: 'template-0', name: 'A used one', ownedByCaller: 1 }
    render(
      <NewMachinePage
        templates={{ value: { ok: true, data: { templates: [used, lab] } } }}
        templateId='template-0'
        administrator={false}
        mayStart={false}
      />,
      { wrapper: wrapperWith() }
    )
    expect(screen.getByRole('radio', { name: 'Lab' })).toBeChecked()
    expect(screen.queryByRole('radio', { name: 'From scratch' })).toBeNull()
    expect(screen.queryByRole('switch', { name: 'Start after creating' })).toBeNull()
  })

  it('creates a machine only once the templates seen last are current', async () => {
    const late = Promise.withResolvers<PageRead<VirtualMachineTemplateList>>()
    render(
      <NewMachinePage
        templates={{ pending: late.promise }}
        administrator={false}
        mayStart
      />,
      { wrapper: wrapperWith([lab]) }
    )
    expect(create()).toBeDisabled()
    await act(async () => late.resolve({ ok: true, data: { templates: [{ ...lab, name: 'Lab 2' }] } }))
    expect(screen.getByRole('radio', { name: 'Lab 2' })).toBeChecked()
    expect(create()).toBeEnabled()
  })
})

describe('a new virtual machine', () => {
  const open = () =>
    render(
      <NewMachinePage
        hosts={hosts}
        templates={templates}
        administrator
        mayStart
      />,
      { wrapper: QueryClientWrapper }
    )
  const summary = () => within(screen.getByRole('complementary', { name: 'Summary' }))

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

  it('says so when the agents could not be read, and when there is none', () => {
    waiting()
    const { unmount } = render(
      <NewMachinePage
        administrator
        mayStart
        hosts={{ value: { ok: false, failure: { kind: 'unavailable', requestId: 'r-9' } } }}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByText('The agents could not be read.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refresh).toHaveBeenCalledOnce()
    unmount()

    render(
      <FeatureFlagsProvider>
        <NewMachinePage
          administrator
          mayStart
          hosts={{ value: { ok: true, data: [] } }}
        />
      </FeatureFlagsProvider>,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByText(/There is no agent yet/)).toBeVisible()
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
      expect.objectContaining({ id: 'template-1', name: 'Ubuntu desktop' })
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

it.each([
  { account: 'an administrator', isPlatformAdmin: true, buttons: 1 },
  { account: 'another account', isPlatformAdmin: false, buttons: 0 }
])('offers $account the right way to a first template in the registry', ({ isPlatformAdmin, buttons }) => {
  render(
    <ShellUserProvider user={{ id: 'ada', name: 'Ada', avatarDataUrl: null, isPlatformAdmin }}>
      <FeatureFlagsProvider>
        <RegistryTemplatesPage
          source={{ value: { ok: true, data: { templates: [] } } }}
          mayStart
        />
      </FeatureFlagsProvider>
    </ShellUserProvider>,
    { wrapper: QueryClientWrapper }
  )
  expect(screen.queryAllByRole('button', { name: 'New template' })).toHaveLength(buttons)
  expect(
    screen.getByRole('heading', { name: isPlatformAdmin ? 'No templates yet' : 'No templates to use' })
  ).toBeVisible()
})

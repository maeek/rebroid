import type { ReactElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render as renderTree, screen, waitFor, within } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MachineInventoryPreview } from '@/app/(protected)/(standard)/machines/(inventory)/machine-inventory-preview'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import {
  deleteShortcutsAction,
  runShortcutAction,
  saveMachineShortcutAction,
  saveShortcutAction
} from '@/server/shortcuts/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { shortcutInputsFromRun } from '@/shared/model/shortcut-inputs'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { renderWithLocale } from '@/test/i18n'
import { ShortcutEditor } from './shortcut-editor'
import { ShortcutList } from './shortcut-list'
import type { OpenableScreens } from './shortcut-draft'
import type {
  MachineShortcut,
  ShortcutMachine,
  ShortcutMachines,
  WorkflowShortcut
} from '@/shared/contracts/workflow-shortcut'

// The editor loads lazily; preload it so the first open does not race a cold import.
beforeAll(async () => {
  await import('./shortcut-editor')
  await import('./machine-shortcut-editor')
})

const navigation = vi.hoisted(() => ({ params: new URLSearchParams() }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: vi.fn(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => navigation.params
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/shortcuts/actions', () => ({
  saveShortcutAction: vi.fn(),
  saveMachineShortcutAction: vi.fn(),
  deleteShortcutAction: vi.fn(),
  deleteShortcutsAction: vi.fn(),
  runShortcutAction: vi.fn()
}))

const first = {
  name: 'Show shop card',
  target: { kind: 'managed', targetDeviceId: 'app', startPolicy: 'start-if-needed', profile: { binding: 'current' } },
  presentation: 'open-viewer-on-success',
  automationId: 'workflow',
  id: 'shortcut-1',
  revision: 2,
  schemaVersion: 1,
  createdAt: '',
  updatedAt: '',
  targetName: 'Selgros',
  workflowName: 'Show card'
} satisfies WorkflowShortcut
const records = [
  first,
  ...['Check parking', 'Check order', 'Show receipt'].map((name, index) => ({
    ...first,
    id: 'shortcut-' + (index + 2),
    name
  }))
]
const render = (ui: ReactElement) => renderTree(ui, { wrapper: QueryClientWrapper })

beforeEach(() => {
  vi.resetAllMocks()
  navigation.params = new URLSearchParams()
})

it('shows two app shortcuts, loads more on demand and applies fresh server state on return', async () => {
  vi.mocked(getBff).mockResolvedValue(records)
  const props = { scope: 'managed' as const, ownerId: 'me', canStart: true, canPinProfile: true }
  const view = render(
    <ShortcutList
      {...props}
      initial={actionOk(records.slice(0, 3))}
    />
  )
  expect(screen.getAllByRole('button', { name: /^Run / })).toHaveLength(2)
  expect(getBff).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
  expect(await screen.findByRole('button', { name: /^Run Show receipt/ })).toBeVisible()
  expect(getBff).toHaveBeenCalledExactlyOnceWith('/api/bff/shortcuts?scope=managed', expect.any(AbortSignal))
  fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }))
  expect(screen.getAllByRole('button', { name: /^Run / })).toHaveLength(2)
  view.rerender(
    <ShortcutList
      {...props}
      initial={actionOk([{ ...first, name: 'Renamed shortcut' }])}
    />
  )
  expect(screen.getByRole('button', { name: /^Run Renamed shortcut/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: /^Run Check parking/ })).not.toBeInTheDocument()
})

it('confirms the selected revisions and keeps the selection available after a removal failure', async () => {
  vi.mocked(deleteShortcutsAction)
    .mockResolvedValueOnce(actionError({ message: 'Could not remove shortcuts.' }))
    .mockResolvedValueOnce(actionOk(null))
  render(
    <ShortcutList
      scope='all'
      ownerId='me'
      canStart
      canPinProfile
      initial={actionOk(records)}
    />
  )
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Run Show shop card/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Select' }))
  fireEvent.click(screen.getByRole('button', { name: 'Select Check parking' }))
  expect(screen.getByRole('button', { name: 'Select Check parking' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'Remove selected shortcuts' }))
  const dialog = await screen.findByRole('dialog', { name: 'Remove 2 shortcuts?' })
  expect(deleteShortcutsAction).not.toHaveBeenCalled()
  const confirm = within(dialog).getByRole('button', { name: 'Remove shortcuts' })
  fireEvent.click(confirm)
  expect(await within(dialog).findByText('Something went wrong. Could not remove shortcuts.')).toBeVisible()
  fireEvent.click(confirm)
  expect(await screen.findByRole('button', { name: /^Run Check order/ })).toBeVisible()
  expect(deleteShortcutsAction).toHaveBeenLastCalledWith(
    records.slice(0, 2).map(({ id, revision }) => ({ id, revision }))
  )
  expect(screen.queryByRole('button', { name: /^Run Show shop card/ })).not.toBeInTheDocument()
  expect(runShortcutAction).not.toHaveBeenCalled()
})

it('preserves an edit on a failed save and submits the owned revision with the selected behavior', async () => {
  vi.mocked(getBff).mockResolvedValue({
    workflows: [{ id: 'workflow', name: 'Show card', machineInputs: [{ key: 'machine', type: 'android' }] }],
    targets: [{ kind: 'managed', id: 'app', name: 'Selgros' }],
    missing: {}
  })
  const saved = { ...first, revision: 3, presentation: 'stay-here' as const, name: 'My shop card' }
  vi.mocked(saveShortcutAction)
    .mockResolvedValueOnce(actionError({ message: 'Workflow service unavailable.' }))
    .mockResolvedValueOnce(actionOk(saved))
  const onSave = vi.fn()
  render(
    <ShortcutEditor
      scope='managed'
      shortcut={first}
      canStart
      canPinProfile
      finalFocus={() => null}
      onClose={() => undefined}
      onSave={onSave}
    />
  )
  const dialog = await screen.findByRole('dialog', { name: 'Edit shortcut' })
  const save = within(dialog).getByRole('button', { name: 'Save shortcut' })
  await waitFor(() => expect(save).toBeEnabled())
  expect(getBff).toHaveBeenCalledExactlyOnceWith('/api/bff/shortcuts/options?scope=managed', expect.any(AbortSignal))
  const name = within(dialog).getByRole('textbox', { name: /Shortcut name/ })
  fireEvent.change(name, { target: { value: 'My shop card' } })
  fireEvent.click(within(dialog).getByRole('switch', { name: 'Open viewer after success' }))
  fireEvent.click(save)
  expect(await within(dialog).findByText('Something went wrong. Workflow service unavailable.')).toBeVisible()
  expect(name).toHaveValue('My shop card')
  expect(saveShortcutAction).toHaveBeenCalledWith(
    { name: saved.name, target: first.target, automationId: 'workflow', presentation: 'stay-here' },
    { id: first.id, revision: first.revision }
  )
  fireEvent.click(save)
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(saved))
})

it('saves an external-device preset with no managed startup or profile fields', async () => {
  const preset = { ...first, target: { kind: 'external' as const, targetDeviceId: 'phone' } }
  vi.mocked(getBff).mockResolvedValue({
    workflows: [{ id: 'workflow', name: 'Show card', machineInputs: [{ key: 'machine', type: 'android' }] }],
    targets: [{ kind: 'external', id: 'phone', name: 'Pixel' }],
    missing: {}
  })
  vi.mocked(saveShortcutAction).mockResolvedValue(actionOk(preset))
  const runWorkflow = vi.fn()
  render(
    <form onSubmit={runWorkflow}>
      <ShortcutEditor
        scope='external'
        prefill={preset}
        canStart
        canPinProfile
        finalFocus={() => null}
        onClose={() => undefined}
        onSave={() => undefined}
      />
    </form>
  )
  const save = await screen.findByRole('button', { name: 'Save shortcut' })
  await waitFor(() => expect(save).toBeEnabled())
  expect(screen.queryByRole('switch', { name: 'Start app if stopped' })).not.toBeInTheDocument()
  fireEvent.click(save)
  expect(saveShortcutAction).toHaveBeenCalledWith(
    { name: preset.name, automationId: preset.automationId, target: preset.target, presentation: preset.presentation },
    undefined
  )
  expect(runWorkflow).not.toHaveBeenCalled()
})

it('keeps the shortcut available when device search hides its target', async () => {
  navigation.params = new URLSearchParams({ q: 'no such app' })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}>
      <TooltipProvider>
        <ShortcutList
          ownerId='me'
          scope='managed'
          canStart
          canPinProfile
          initial={actionOk([first])}
        />
        <MachineInventoryPreview />
      </TooltipProvider>
    </QueryClientProvider>
  )
  expect(await screen.findByText('No matching devices')).toBeVisible()
  expect(screen.getByRole('button', { name: /^Run Show shop card/ })).toBeEnabled()
  expect(getBff).not.toHaveBeenCalled()
})

it.each(['managed', 'external'] as const)(
  'reviews reusable text and discards one-run secrets from a %s launch preset',
  async scope => {
    const workflow = {
      id: 'workflow',
      name: 'Show card',
      machineInputs: [{ key: 'machine', type: 'android' as const }],
      inputRevision: 3,
      inputs: [
        { key: 'city', type: 'text' as const, default: 'Paris' },
        { key: 'token', type: 'secret' as const }
      ]
    }
    const target = scope === 'managed' ? first.target : { kind: 'external' as const, targetDeviceId: 'phone' }
    const preset = {
      ...first,
      target,
      inputSettings: shortcutInputsFromRun(workflow, { city: 'Denver', token: 'do-not-save' })
    }
    vi.mocked(getBff).mockResolvedValue({
      workflows: [workflow],
      targets: [{ kind: scope, id: target.targetDeviceId, name: 'Phone' }],
      missing: {}
    })
    vi.mocked(saveShortcutAction).mockResolvedValue(actionOk(first))
    render(
      <ShortcutEditor
        scope={scope}
        prefill={preset}
        canStart
        canPinProfile
        finalFocus={() => null}
        onClose={() => undefined}
        onSave={() => undefined}
      />
    )
    expect(await screen.findByLabelText('city')).toHaveValue('Denver')
    expect(screen.getByText('The workflow default is “Paris”.')).toBeVisible()
    expect(screen.getByRole('switch', { name: 'Review inputs before each run' })).toBeChecked()
    expect(screen.queryByDisplayValue('do-not-save')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save shortcut' }))
    await waitFor(() =>
      expect(saveShortcutAction).toHaveBeenCalledWith(
        expect.objectContaining({
          target,
          inputSettings: { revision: 3, textValues: { city: 'Denver' }, askBeforeRun: true }
        }),
        undefined
      )
    )
    expect(JSON.stringify(vi.mocked(saveShortcutAction).mock.calls)).not.toContain('do-not-save')
  }
)

describe('a shortcut that opens a machine', () => {
  const id = 'a0000000-0000-4000-8000-000000000001'
  const phone: ShortcutMachine = {
    target: { kind: 'managed', targetDeviceId: 'phone' },
    name: 'Lab phone',
    description: 'Maps'
  }
  const server: ShortcutMachine = {
    target: { kind: 'virtual-machine', hostId: 'lab', uuid: id },
    name: 'Build server',
    description: 'Lab server',
    picture: { icon: 'debian' }
  }
  const workspace: ShortcutMachine = { target: { kind: 'container-workspace', id }, name: 'Research' }
  const remote: ShortcutMachine = { target: { kind: 'remote-desktop', id }, name: 'Office' }
  const external: ShortcutMachine = { target: { kind: 'external', targetDeviceId: 'pixel' }, name: 'Pixel' }
  const all: ShortcutMachines = { machines: [phone, server, workspace, remote, external], unread: [] }
  const savedFor = ({ target, name, picture }: ShortcutMachine): MachineShortcut => ({
    kind: 'device',
    id: 'saved',
    target,
    name,
    targetName: name,
    picture,
    revision: 1,
    schemaVersion: 1,
    createdAt: '',
    updatedAt: ''
  })

  beforeEach(() => {
    vi.mocked(usePathname).mockReturnValue('/machines')
  })

  const openEditor = async (initial: MachineShortcut[] = []) => {
    render(
      <ShortcutList
        scope='all'
        ownerId='me'
        canStart={false}
        canPinProfile={false}
        canRunWorkflows={false}
        initial={actionOk(initial)}
      />
    )
    if (!initial.length) {
      fireEvent.click(screen.getByRole('button', { name: 'New shortcut' }))
      return screen.findByRole('dialog', { name: 'New machine shortcut' })
    }
    fireEvent.contextMenu(screen.getByRole('link', { name: /^Open / }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    return screen.findByRole('dialog', { name: 'Edit machine shortcut' })
  }
  const openPicker = async (dialog: HTMLElement) => {
    const picker = within(dialog).getByRole('combobox', { name: /^Machine/ })
    await waitFor(() => expect(picker).toBeEnabled())
    fireEvent.click(picker)
    return picker
  }

  it.each([
    [phone, '/machines/android/phone'],
    [server, `/machines/vm/lab/${id}`],
    [workspace, `/machines/containers/${id}`],
    [remote, `/machines/remote/${id}`],
    [external, '/machines/external/pixel']
  ])('saves and opens $target.kind without workflows', async (machine, href) => {
    vi.mocked(usePathname).mockReturnValue(href)
    vi.mocked(getBff).mockResolvedValue(all)
    vi.mocked(saveMachineShortcutAction).mockResolvedValue(actionOk(savedFor(machine)))
    const dialog = await openEditor()
    await openPicker(dialog)
    fireEvent.click(await screen.findByRole('option', { name: new RegExp(machine.name) }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save shortcut' }))
    const link = await screen.findByRole('link', { name: new RegExp(`^Open ${machine.name}`) })
    expect(link).toHaveAttribute('href', href)
    expect(link).toHaveAttribute('aria-current', 'page')
    expect(getBff).toHaveBeenCalledExactlyOnceWith(
      '/api/bff/shortcuts/options?kind=machine&scope=all',
      expect.any(AbortSignal)
    )
    expect(saveMachineShortcutAction).toHaveBeenCalledWith(
      { kind: 'device', name: machine.name, target: machine.target },
      undefined
    )
    expect(runShortcutAction).not.toHaveBeenCalled()
  })

  it('groups the machines by kind, each with its icon and what tells it apart', async () => {
    vi.mocked(getBff).mockResolvedValue(all)
    await openPicker(await openEditor())
    const groups = await screen.findAllByRole('group')
    expect(
      groups.map(group =>
        within(group)
          .getAllByRole('option')
          .map(option => option.textContent)
      )
    ).toEqual([['LABLab phoneMaps'], ['Build serverLab server'], ['Research'], ['Office'], ['Pixel']])
    for (const [index, name] of [
      'Virtual devices',
      'Virtual machines',
      'Containers',
      'Remote desktops',
      'External devices'
    ].entries())
      expect(groups[index]).toHaveAccessibleName(name)
    // eslint-disable-next-line testing-library/no-node-access -- The icon is decorative, so it has no role to query.
    expect(groups[1].querySelector('[data-machine-icon="debian"]')).toBeInTheDocument()
  })

  it('names the kinds that could not be read, offers the others and reads again', async () => {
    vi.mocked(getBff)
      .mockResolvedValueOnce({ machines: [phone], unread: ['virtual-machine', 'remote-desktop'] })
      .mockResolvedValueOnce(all)
    const dialog = await openEditor()
    expect(await within(dialog).findByText('Some machines may be missing')).toBeVisible()
    expect(within(dialog).getByText(/Virtual machines and Remote desktops/)).toBeVisible()
    expect(within(dialog).getByRole('combobox')).toBeEnabled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(within(dialog).queryByText('Some machines may be missing')).toBeNull())
    await openPicker(dialog)
    expect(await screen.findByRole('option', { name: /Build server/ })).toBeVisible()
  })

  it('says that there are no machines only when every kind was read', async () => {
    vi.mocked(getBff).mockResolvedValue({ machines: [], unread: [] })
    const dialog = await openEditor()
    expect(await within(dialog).findByText('No machines are available.')).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Save shortcut' })).toBeDisabled()
  })

  it('edits a shortcut to a virtual machine of one host, not the one with its id on another', async () => {
    const twin: ShortcutMachine = {
      ...server,
      target: { kind: 'virtual-machine', hostId: 'attic', uuid: id },
      name: 'Restored server'
    }
    vi.mocked(getBff).mockResolvedValue({ machines: [server, twin], unread: [] })
    vi.mocked(saveMachineShortcutAction).mockResolvedValue(actionOk({ ...savedFor(twin), name: 'Spare' }))
    const dialog = await openEditor([savedFor(twin)])
    const save = within(dialog).getByRole('button', { name: 'Save shortcut' })
    await waitFor(() => expect(save).toBeEnabled())
    expect(within(dialog).getByRole('combobox', { name: /^Machine/ })).toHaveValue('Restored server')
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Shortcut name/ }), { target: { value: 'Spare' } })
    fireEvent.click(save)
    await waitFor(() =>
      expect(saveMachineShortcutAction).toHaveBeenCalledWith(
        { kind: 'device', name: 'Spare', target: twin.target },
        { id: 'saved', revision: 1 }
      )
    )
    expect(await screen.findByText('Virtual machine · Restored server')).toBeVisible()
  })
})

it('shows a failed server read and replaces it with a retried page', async () => {
  vi.mocked(getBff).mockResolvedValue(records.slice(0, 3))
  render(
    <ShortcutList
      scope='managed'
      ownerId='me'
      canStart
      canPinProfile
      initial={actionError({ message: 'Shortcuts are unavailable.' })}
    />
  )
  expect(screen.getByText('Something went wrong. Shortcuts are unavailable.')).toBeInTheDocument()
  expect(getBff).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByRole('button', { name: /^Run Show shop card/ })).toBeVisible()
  expect(getBff).toHaveBeenCalledExactlyOnceWith('/api/bff/shortcuts?scope=managed&limit=3', expect.any(AbortSignal))
  expect(screen.queryByText(/Shortcuts are unavailable\./)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Show more' })).toBeEnabled()
})

it('asks to remove the selected shortcuts with Polish plural forms', async () => {
  renderWithLocale(
    <ShortcutList
      scope='all'
      ownerId='me'
      canStart
      canPinProfile
      initial={actionOk(records)}
    />,
    'pl',
    { wrapper: QueryClientWrapper }
  )
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Uruchom Show shop card/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Zaznacz' }))
  fireEvent.click(screen.getByRole('button', { name: 'Zaznacz Check parking' }))
  expect(screen.getByRole('status')).toHaveTextContent('Zaznaczono: 2')
  fireEvent.click(screen.getByRole('button', { name: 'Usuń zaznaczone skróty' }))
  const dialog = await screen.findByRole('dialog', { name: 'Usunąć 2 skróty?' })
  expect(within(dialog).getByRole('button', { name: 'Usuń skróty' })).toBeVisible()
})

describe('a shortcut for another machine', () => {
  const server = (hostId: string, name: string) => ({
    kind: 'virtual-machine' as const,
    hostId,
    hostName: `Host ${hostId}`,
    description: `Host ${hostId}`,
    id: 'uuid',
    name,
    icon: null
  })
  const workflowFor = (type: 'android' | 'virtual-machine' | 'docker') => ({
    id: type,
    name: `For ${type}`,
    machineInputs: [{ key: 'machine', type }]
  })
  const options = {
    workflows: [workflowFor('android'), workflowFor('virtual-machine'), workflowFor('docker')],
    targets: [
      { kind: 'managed', id: 'app', name: 'Selgros' },
      server('lab', 'Build server'),
      server('attic', 'Spare server'),
      { kind: 'container', id: 'web', containerId: 'c1', name: 'web', description: 'nginx:1' }
    ],
    missing: {}
  }
  const onServer: WorkflowShortcut = {
    ...first,
    automationId: 'virtual-machine',
    presentation: 'stay-here',
    target: { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' },
    targetName: 'Build server'
  }

  const open = async (
    props: { shortcut?: WorkflowShortcut; openable?: OpenableScreens },
    choices: object = options
  ) => {
    vi.mocked(getBff).mockResolvedValue(choices)
    vi.mocked(saveShortcutAction).mockResolvedValue(actionOk(onServer))
    render(
      <ShortcutEditor
        scope='all'
        canStart
        canPinProfile
        finalFocus={() => null}
        onClose={() => undefined}
        onSave={() => undefined}
        {...props}
      />
    )
    const field = await screen.findByRole('combobox', { name: /^Workflow/ })
    await waitFor(() => expect(field).toBeEnabled())
  }
  const pick = async (field: RegExp, option: RegExp) => {
    fireEvent.click(screen.getByRole('combobox', { name: field }))
    fireEvent.click(await screen.findByRole('option', { name: option }))
  }
  const save = () => screen.getByRole('button', { name: 'Save shortcut' })

  it('offers the machines of the workflow and opens the console of a virtual machine', async () => {
    await open({ openable: { console: true, container: true } })
    expect(screen.queryByRole('switch')).toBeNull()
    await pick(/^Workflow/, /^For virtual-machine/)
    fireEvent.click(screen.getByRole('combobox', { name: /^Machine/ }))
    expect(await screen.findAllByRole('option')).toHaveLength(2)
    fireEvent.click(screen.getByRole('option', { name: /^Spare server.*Host attic/ }))
    fireEvent.click(screen.getByRole('switch', { name: 'Open console after success' }))
    fireEvent.click(save())
    await waitFor(() =>
      expect(saveShortcutAction).toHaveBeenCalledWith(
        {
          name: 'For virtual-machine',
          automationId: 'virtual-machine',
          presentation: 'open-viewer-on-success',
          target: { kind: 'virtual-machine', hostId: 'attic', uuid: 'uuid' }
        },
        undefined
      )
    )
  })

  it('has nothing to open for a container, and names the one that was picked', async () => {
    await open({ openable: { console: true, container: true } })
    await pick(/^Workflow/, /^For docker/)
    await pick(/^Machine/, /^web/)
    expect(screen.queryByRole('switch')).toBeNull()
    fireEvent.click(save())
    await waitFor(() =>
      expect(saveShortcutAction).toHaveBeenCalledWith(
        expect.objectContaining({
          presentation: 'stay-here',
          target: { kind: 'container', name: 'web', id: 'c1' }
        }),
        undefined
      )
    )
  })

  it('does not offer a console that the account may not open', async () => {
    await open({ shortcut: onServer })
    expect(await screen.findByRole('combobox', { name: /^Machine/ })).toHaveValue('Build server')
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('clears the machine for a workflow of another type', async () => {
    await open({ shortcut: onServer })
    expect(save()).toBeEnabled()
    await pick(/^Workflow/, /^For android/)
    expect(screen.getByRole('combobox', { name: /^Machine/ })).toHaveValue('')
    expect(save()).toBeDisabled()
  })

  it.each([
    [
      'is gone',
      { targets: [server('attic', 'Spare server')] },
      'This machine is not available. Choose another machine.'
    ],
    [
      'is of another type than the workflow is now',
      { workflows: [{ ...workflowFor('android'), id: 'virtual-machine' }] },
      'This workflow now runs on devices. Choose a device.'
    ]
  ])('asks for another machine when the saved one %s', async (_, over, text) => {
    await open({ shortcut: onServer }, { ...options, ...over })
    expect(await screen.findByText(text)).toBeVisible()
    expect(screen.getByRole('combobox', { name: /^Machine/ })).toHaveValue('')
    expect(save()).toBeDisabled()
  })

  it('says why there are no containers', async () => {
    await open({}, { ...options, targets: [], missing: { docker: 'containerEngineAway' } })
    await pick(/^Workflow/, /^For docker/)
    expect(await screen.findByText('Could not load containers')).toBeVisible()
    expect(screen.queryByRole('combobox', { name: /^Machine/ })).toBeNull()
  })
})

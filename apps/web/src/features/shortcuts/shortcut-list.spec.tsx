import type { ReactElement } from 'react'
import { fireEvent, render as renderTree, screen, waitFor, within } from '@testing-library/react'
import { usePathname } from 'next/navigation'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { saveMachineShortcutAction, saveShortcutAction } from '@/server/shortcuts/actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { ShortcutEditor } from './shortcut-editor'
import { ShortcutList } from './shortcut-list'
import type { MachineShortcut, ShortcutMachine, WorkflowShortcut } from '@/shared/contracts/workflow-shortcut'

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
const render = (ui: ReactElement) => renderTree(ui, { wrapper: QueryClientWrapper })

beforeEach(() => {
  vi.resetAllMocks()
  navigation.params = new URLSearchParams()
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

describe('a shortcut that opens a machine', () => {
  const id = 'a0000000-0000-4000-8000-000000000001'
  const server: ShortcutMachine = {
    target: { kind: 'virtual-machine', hostId: 'lab', uuid: id },
    name: 'Build server',
    description: 'Lab server',
    picture: { icon: 'debian' }
  }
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

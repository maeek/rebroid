import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  addWebhookListenerAction,
  updateWebhookListenerAction
} from '@/server/orchestrator/automations/webhook-actions'
import { actionOk } from '@/shared/actions/action-result'
import { WebhookListenerDialog } from './listener-dialog'
import type { ListenerMachines } from './listener-target'
import type { AutomationOption, WorkflowRunMachine } from '@/shared/contracts/automation'
import type { WebhookListener } from '@/shared/contracts/webhooks'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({
  addWebhookListenerAction: vi.fn(),
  updateWebhookListenerAction: vi.fn()
}))

const workflow = {
  id: 'w',
  name: 'Prepare release',
  machineInputs: [{ key: 'machine', type: 'android' }],
  description: null,
  tags: [],
  topLevelStepCount: 0,
  inputs: [
    { key: 'release', type: 'text' },
    { key: 'signingKey', type: 'secret' }
  ]
} satisfies AutomationOption
const listener: WebhookListener = {
  id: 'listener',
  workflowId: 'w',
  targetDeviceId: 'd',
  target: { kind: 'device', id: 'd' },
  revision: 1,
  startPolicy: 'require-running',
  mappings: { release: '/tag' },
  configuredSecrets: ['signingKey']
}
const phone = { kind: 'external' as const, id: 'd', name: 'Shop phone', transport: 'tcp' as const, verified: true }
const server = (hostId: string, name: string, extra?: { unowned: boolean }): WorkflowRunMachine => ({
  kind: 'virtual-machine',
  hostId,
  hostName: `Host ${hostId}`,
  description: `Host ${hostId}`,
  id: 'uuid',
  name,
  icon: null,
  ...extra
})
const machines = (over: Partial<ListenerMachines> = {}): ListenerMachines => ({
  targets: [phone],
  hostedMachines: [],
  missing: {},
  canStart: false,
  canSwitchProfile: false,
  ...over
})
const form = (revision: number, inputRevision = 4, inputs: AutomationOption['inputs'] = workflow.inputs) => (
  <WebhookListenerDialog
    endpointId='endpoint'
    workflows={[{ ...workflow, inputs, inputRevision }]}
    machines={machines()}
    listener={{ ...listener, revision }}
  />
)

describe('editing listener inputs', () => {
  it('submits the opened revision and omits saved secrets when only a mapping changed', async () => {
    vi.mocked(updateWebhookListenerAction).mockResolvedValue(
      actionOk({
        id: 'endpoint',
        name: 'Releases',
        enabled: true,
        allowedMethods: ['POST'],
        expiresAt: null,
        listeners: [listener]
      })
    )
    const { rerender } = render(form(1))
    fireEvent.click(screen.getByRole('button', { name: 'Edit listener' }))
    expect(await screen.findByText('Secret saved')).toBeVisible()
    expect(screen.queryByLabelText('signingKey secret')).toBeNull()
    fireEvent.change(screen.getByLabelText('release JSON Pointer'), { target: { value: '/release/tag' } })
    rerender(form(2, 5))
    fireEvent.click(screen.getByRole('button', { name: 'Save listener' }))
    await waitFor(() =>
      expect(updateWebhookListenerAction).toHaveBeenCalledWith({
        id: 'endpoint',
        listenerId: 'listener',
        listener: {
          revision: 1,
          workflowRevision: 4,
          mappings: { release: '/release/tag' },
          values: {}
        }
      })
    )
  })
  it('keeps an open secret replacement bound to its original declaration after the workflow refreshes', async () => {
    vi.mocked(updateWebhookListenerAction).mockClear()
    const { rerender } = render(form(1))
    fireEvent.click(screen.getByRole('button', { name: 'Edit listener' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Replace secret' }))
    fireEvent.change(screen.getByLabelText('signingKey secret'), { target: { value: 'sample replacement' } })
    rerender(
      form(1, 5, [
        { key: 'release', type: 'text' },
        { key: 'signingKey', type: 'text' }
      ])
    )
    expect(screen.getByLabelText('signingKey secret')).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Save listener' }))
    await waitFor(() =>
      expect(updateWebhookListenerAction).toHaveBeenCalledWith({
        id: 'endpoint',
        listenerId: 'listener',
        listener: {
          revision: 1,
          workflowRevision: 4,
          values: {},
          mappings: { release: '/tag' },
          secretChanges: { signingKey: 'sample replacement' }
        }
      })
    )
  })
  it('requires explicit replacement or confirmed removal', async () => {
    vi.mocked(updateWebhookListenerAction).mockClear()
    render(form(1))
    fireEvent.click(screen.getByRole('button', { name: 'Edit listener' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Replace secret' }))
    const secret = screen.getByLabelText('signingKey secret')
    expect(secret).toHaveValue('')
    fireEvent.change(secret, { target: { value: 'discard me' } })
    fireEvent.click(screen.getByRole('button', { name: 'Keep saved secret' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove secret' }))
    const confirm = await screen.findByRole('dialog', { name: 'Remove saved secret?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove secret' }))
    await waitFor(() => expect(confirm).not.toBeInTheDocument())
    expect(within(screen.getByRole('group', { name: 'Input bindings' })).getAllByRole('combobox')[0]).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Save listener' }))
    await waitFor(() =>
      expect(updateWebhookListenerAction).toHaveBeenCalledWith({
        id: 'endpoint',
        listenerId: 'listener',
        listener: {
          revision: 1,
          workflowRevision: 4,
          mappings: { release: '/tag' },
          values: {},
          secretChanges: { signingKey: null }
        }
      })
    )
  })
})

describe('the machine of a listener', () => {
  const saved = actionOk({
    id: 'endpoint',
    name: 'Releases',
    enabled: true,
    allowedMethods: ['POST' as const],
    expiresAt: null,
    listeners: []
  })
  const workflowFor = (type: 'android' | 'virtual-machine' | 'docker', id: string = type): AutomationOption => ({
    ...workflow,
    id,
    name: `For ${type}`,
    machineInputs: [{ key: 'machine', type }],
    inputs: [],
    inputRevision: 4
  })
  const onServer: WebhookListener = {
    ...listener,
    workflowId: 'virtual-machine',
    target: { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' },
    targetDeviceId: 'uuid',
    mappings: {},
    configuredSecrets: []
  }
  const servers = [server('lab', 'Build server'), server('attic', 'Spare server')]

  const open = async (props: Partial<Parameters<typeof WebhookListenerDialog>[0]>) => {
    vi.mocked(addWebhookListenerAction).mockReset().mockResolvedValue(saved)
    vi.mocked(updateWebhookListenerAction).mockReset().mockResolvedValue(saved)
    render(
      <WebhookListenerDialog
        endpointId='endpoint'
        workflows={[workflowFor('android'), workflowFor('virtual-machine'), workflowFor('docker')]}
        machines={machines({ hostedMachines: servers })}
        {...props}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: props.listener ? 'Edit listener' : 'Add listener' }))
    const dialog = await screen.findByRole('dialog')
    // The first focus opens the list of the field that gets it.
    if (props.listener) await waitFor(() => expect(dialog).toHaveFocus())
    else await screen.findByRole('listbox')
  }
  const pick = async (field: RegExp, option: RegExp) => {
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('combobox', { name: field }))
    fireEvent.click(await screen.findByRole('option', { name: option }))
  }

  it('offers the machines of the workflow, and clears the machine for a workflow of another type', async () => {
    await open({})
    const dialog = within(screen.getByRole('dialog'))
    await pick(/^Workflow/, /^For virtual-machine/)
    fireEvent.click(dialog.getByRole('combobox', { name: /^Machine/ }))
    expect((await screen.findAllByRole('option')).map(option => option.textContent)).toEqual([
      expect.stringMatching(/^Build server.*Host lab/),
      expect.stringMatching(/^Spare server.*Host attic/)
    ])
    fireEvent.click(screen.getByRole('option', { name: /^Spare server/ }))
    expect(dialog.getByRole('button', { name: 'Add listener' })).toBeEnabled()
    await pick(/^Workflow/, /^For android/)
    expect(dialog.getByRole('combobox', { name: /^Machine/ })).toHaveValue('')
    expect(dialog.getByRole('button', { name: 'Add listener' })).toBeDisabled()
    await pick(/^Workflow/, /^For virtual-machine/)
    expect(dialog.getByRole('combobox', { name: /^Machine/ })).toHaveValue('')
    await pick(/^Machine/, /^Spare server/)
    fireEvent.click(dialog.getByRole('button', { name: 'Add listener' }))
    await waitFor(() =>
      expect(addWebhookListenerAction).toHaveBeenCalledWith({
        id: 'endpoint',
        listener: {
          workflowId: 'virtual-machine',
          workflowRevision: 4,
          target: { kind: 'virtual-machine', hostId: 'attic', uuid: 'uuid' },
          mappings: {},
          values: {}
        }
      })
    )
  })

  it('sends how to start a device', async () => {
    await open({})
    const dialog = within(screen.getByRole('dialog'))
    await pick(/^Workflow/, /^For android/)
    await pick(/^Machine/, /^Shop phone/)
    fireEvent.click(dialog.getByRole('button', { name: 'Add listener' }))
    await waitFor(() =>
      expect(addWebhookListenerAction).toHaveBeenCalledWith({
        id: 'endpoint',
        listener: expect.objectContaining({ target: { kind: 'device', id: 'd' }, startPolicy: 'require-running' })
      })
    )
  })

  it('says that a webhook cannot start a workflow for containers', async () => {
    await open({})
    const dialog = within(screen.getByRole('dialog'))
    await pick(/^Workflow/, /^For docker/)
    expect(dialog.getByText('Webhooks do not start workflows for Docker containers')).toBeVisible()
    expect(dialog.queryByRole('combobox', { name: /^Machine/ })).toBeNull()
    expect(dialog.getByRole('button', { name: 'Add listener' })).toBeDisabled()
  })

  it('shows the machine of a saved listener and sends another one only when it is picked', async () => {
    await open({ listener: onServer })
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole('combobox', { name: /^Machine/ })).toHaveValue('Build server')
    await pick(/^Machine/, /^Spare server/)
    await pick(/^Machine/, /^Build server/)
    fireEvent.click(dialog.getByRole('button', { name: 'Save listener' }))
    await waitFor(() => expect(updateWebhookListenerAction).toHaveBeenCalledOnce())
    expect(updateWebhookListenerAction).toHaveBeenLastCalledWith({
      id: 'endpoint',
      listenerId: 'listener',
      listener: {
        revision: 1,
        workflowRevision: 4,
        mappings: {},
        values: {}
      }
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Edit listener' }))
    const again = within(await screen.findByRole('dialog'))
    await pick(/^Machine/, /^Spare server/)
    fireEvent.click(again.getByRole('button', { name: 'Save listener' }))
    await waitFor(() =>
      expect(updateWebhookListenerAction).toHaveBeenLastCalledWith({
        id: 'endpoint',
        listenerId: 'listener',
        listener: expect.objectContaining({ target: { kind: 'virtual-machine', hostId: 'attic', uuid: 'uuid' } })
      })
    )
  })

  it.each([
    ['is gone', { hostedMachines: [servers[1]] }, 'This machine is not available. Choose another machine.'],
    [
      'has no owner',
      { hostedMachines: [server('lab', 'Build server', { unowned: true }), servers[1]] },
      'This machine has no owner'
    ]
  ])('requires another machine when the saved one %s', async (_, over, text) => {
    await open({ listener: onServer, machines: machines(over) })
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText(text)).toBeVisible()
    expect(dialog.getByRole('combobox', { name: /^Machine/ })).toHaveValue('')
    expect(dialog.getByRole('button', { name: 'Save listener' })).toBeDisabled()
    await pick(/^Machine/, /^Spare server/)
    expect(dialog.queryByText(text)).toBeNull()
    expect(dialog.getByRole('button', { name: 'Save listener' })).toBeEnabled()
  })

  it('requires a machine of the new type after the workflow changed', async () => {
    await open({
      workflows: [workflowFor('android', 'virtual-machine')],
      listener: onServer
    })
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('This workflow now runs on devices. Choose a device.')).toBeVisible()
    expect(dialog.getByRole('button', { name: 'Save listener' })).toBeDisabled()
  })

  it('keeps a machine that could not be read while the inputs change', async () => {
    await open({
      listener: onServer,
      machines: machines({ missing: { 'virtual-machine': 'failed' } })
    })
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('Could not load virtual machines')).toBeVisible()
    fireEvent.click(dialog.getByRole('button', { name: 'Save listener' }))
    await waitFor(() => expect(updateWebhookListenerAction).toHaveBeenCalledOnce())
    expect(vi.mocked(updateWebhookListenerAction).mock.lastCall?.[0].listener).not.toHaveProperty('target')
  })
})

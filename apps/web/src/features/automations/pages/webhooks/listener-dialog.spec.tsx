import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { updateWebhookListenerAction } from '@/server/orchestrator/automations/webhook-actions'
import { actionOk } from '@/shared/actions/action-result'
import { WebhookListenerDialog } from './listener-dialog'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { WebhookListener } from '@/shared/contracts/webhooks'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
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
const form = (revision: number, inputRevision = 4, inputs: AutomationOption['inputs'] = workflow.inputs) => (
  <WebhookListenerDialog
    endpointId='endpoint'
    workflows={[{ ...workflow, inputs, inputRevision }]}
    targets={[]}
    canStart={false}
    canSwitchProfile={false}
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
    fireEvent.click(screen.getByRole('button', { name: 'Edit bindings' }))
    expect(await screen.findByText('Secret saved')).toBeVisible()
    expect(screen.queryByLabelText('signingKey secret')).toBeNull()
    fireEvent.change(screen.getByLabelText('release JSON Pointer'), { target: { value: '/release/tag' } })
    rerender(form(2, 5))
    fireEvent.click(screen.getByRole('button', { name: 'Save bindings' }))
    await waitFor(() =>
      expect(updateWebhookListenerAction).toHaveBeenCalledWith('endpoint', 'listener', {
        revision: 1,
        workflowRevision: 4,
        mappings: { release: '/release/tag' },
        values: {}
      })
    )
  })
  it('keeps an open secret replacement bound to its original declaration after the workflow refreshes', async () => {
    vi.mocked(updateWebhookListenerAction).mockClear()
    const { rerender } = render(form(1))
    fireEvent.click(screen.getByRole('button', { name: 'Edit bindings' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Replace secret' }))
    fireEvent.change(screen.getByLabelText('signingKey secret'), { target: { value: 'sample replacement' } })
    rerender(
      form(1, 5, [
        { key: 'release', type: 'text' },
        { key: 'signingKey', type: 'text' }
      ])
    )
    expect(screen.getByLabelText('signingKey secret')).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Save bindings' }))
    await waitFor(() =>
      expect(updateWebhookListenerAction).toHaveBeenCalledWith('endpoint', 'listener', {
        revision: 1,
        workflowRevision: 4,
        values: {},
        mappings: { release: '/tag' },
        secretChanges: { signingKey: 'sample replacement' }
      })
    )
  })
  it('requires explicit replacement or confirmed removal', async () => {
    vi.mocked(updateWebhookListenerAction).mockClear()
    render(form(1))
    fireEvent.click(screen.getByRole('button', { name: 'Edit bindings' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Replace secret' }))
    const secret = screen.getByLabelText('signingKey secret')
    expect(secret).toHaveValue('')
    fireEvent.change(secret, { target: { value: 'discard me' } })
    fireEvent.click(screen.getByRole('button', { name: 'Keep saved secret' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove secret' }))
    const confirm = await screen.findByRole('dialog', { name: 'Remove saved secret?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove secret' }))
    await waitFor(() => expect(confirm).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Save bindings' }))
    await waitFor(() =>
      expect(updateWebhookListenerAction).toHaveBeenCalledWith('endpoint', 'listener', {
        revision: 1,
        workflowRevision: 4,
        mappings: { release: '/tag' },
        values: {},
        secretChanges: { signingKey: null }
      })
    )
  })
})

it('says why a new listener cannot use a workflow for virtual machines', async () => {
  render(
    <WebhookListenerDialog
      endpointId='endpoint'
      workflows={[]}
      fixedWorkflow={{ ...workflow, machineInputs: [{ key: 'machine', type: 'virtual-machine' }], inputRevision: 4 }}
      targets={[{ id: 'phone', name: 'Shop phone', transport: 'tcp', verified: true }]}
      canStart={false}
      canSwitchProfile={false}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Add listener' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByText('This workflow runs on virtual machines only')).toBeVisible()
  fireEvent.click(dialog.getByRole('combobox', { name: /device/i }))
  fireEvent.click(await screen.findByRole('option', { name: /^Shop phone/ }))
  expect(dialog.getByRole('button', { name: 'Add listener' })).toBeDisabled()
})

it('says why the inputs of a listener cannot be saved after its workflow changed to virtual machines', async () => {
  render(
    <WebhookListenerDialog
      endpointId='endpoint'
      workflows={[{ ...workflow, machineInputs: [{ key: 'machine', type: 'virtual-machine' }], inputRevision: 5 }]}
      targets={[]}
      canStart={false}
      canSwitchProfile={false}
      listener={listener}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Edit bindings' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByText('This workflow runs on virtual machines only')).toBeVisible()
  expect(dialog.getByRole('button', { name: 'Save bindings' })).toBeDisabled()
})

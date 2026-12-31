import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { addWebhookListenerAction, createWebhookAction } from '@/server/orchestrator/automations/webhook-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { AddTriggerDialog } from './webhook-trigger-dialog'
import type { AutomationOption } from '@/shared/contracts/automation'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({
  addWebhookListenerAction: vi.fn(),
  createWebhookAction: vi.fn()
}))

const onSchedule = vi.fn()

const dialog = (machineInputs: AutomationOption['machineInputs'], canWebhook = true) => (
  <AddTriggerDialog
    open
    onOpenChange={() => undefined}
    canWebhook={canWebhook}
    onSchedule={onSchedule}
    workflow={{
      id: 'w',
      name: 'Start server',
      machineInputs,
      description: null,
      tags: [],
      topLevelStepCount: 1,
      inputRevision: 1
    }}
    endpoints={[]}
    machines={{
      targets: [],
      hostedMachines: [
        {
          kind: 'virtual-machine',
          hostId: 'lab',
          id: 'uuid',
          name: 'Build server',
          icon: null,
          description: 'Lab host'
        },
        { kind: 'container', id: 'db', name: 'db' }
      ],
      missing: {},
      canStart: false,
      canSwitchProfile: false
    }}
    dirty={false}
    onAdded={() => undefined}
  />
)

it('adds a webhook that starts a workflow on a virtual machine', async () => {
  const endpoint = {
    id: 'hook',
    name: 'Start server webhook',
    enabled: true,
    allowedMethods: ['POST' as const],
    expiresAt: null,
    listeners: []
  }
  vi.mocked(createWebhookAction).mockResolvedValue(actionOk({ endpoint, capability: 'secret' }))
  vi.mocked(addWebhookListenerAction).mockResolvedValue(actionOk(endpoint))
  render(dialog([{ key: 'machine', type: 'virtual-machine' }]))
  fireEvent.click(screen.getByRole('button', { name: /^Incoming webhook/ }))
  const form = within(screen.getByRole('dialog', { name: 'Add webhook trigger' }))
  const add = form.getByRole('button', { name: 'Create webhook and add trigger' })
  expect(add).toBeDisabled()
  fireEvent.click(form.getByRole('combobox', { name: /^Machine/ }))
  fireEvent.click(await screen.findByRole('option', { name: /^Build server/ }))
  fireEvent.click(add)
  await waitFor(() =>
    expect(addWebhookListenerAction).toHaveBeenCalledWith({
      id: 'hook',
      listener: {
        workflowId: 'w',
        workflowRevision: 1,
        target: { kind: 'virtual-machine', hostId: 'lab', uuid: 'uuid' },
        mappings: {},
        values: {}
      }
    })
  )
})

it('keeps the new URL when the trigger fails, and does not create a second webhook on the next try', async () => {
  const endpoint = {
    id: 'hook',
    name: 'Start server webhook',
    enabled: true,
    allowedMethods: ['POST' as const],
    expiresAt: null,
    listeners: []
  }
  vi.mocked(createWebhookAction)
    .mockReset()
    .mockResolvedValue(actionOk({ endpoint, capability: 'se/cret' }))
  vi.mocked(addWebhookListenerAction)
    .mockReset()
    .mockResolvedValueOnce(actionError({ code: 'conflict', message: 'The workflow changed.' }))
    .mockResolvedValueOnce(actionOk(endpoint))
  render(dialog([{ key: 'machine', type: 'virtual-machine' }]))
  fireEvent.click(screen.getByRole('button', { name: /^Incoming webhook/ }))
  fireEvent.click(screen.getByRole('combobox', { name: /^Machine/ }))
  fireEvent.click(await screen.findByRole('option', { name: /^Build server/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Create webhook and add trigger' }))
  expect(await screen.findByText(/webhook was created/i)).toBeVisible()
  expect(screen.getByRole('alert')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Add trigger' }))
  await waitFor(() => expect(addWebhookListenerAction).toHaveBeenCalledTimes(2))
  expect(createWebhookAction).toHaveBeenCalledOnce()
  expect(vi.mocked(addWebhookListenerAction).mock.calls.map(([{ id }]) => id)).toEqual(['hook', 'hook'])
})

it('offers a schedule but no webhook for a workflow for containers', () => {
  render(dialog([{ key: 'machine', type: 'docker' }]))
  expect(screen.queryByRole('button', { name: /^Incoming webhook/ })).toBeNull()
  expect(screen.getByText('Webhooks do not start workflows for Docker containers')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /^Schedule/ }))
  expect(onSchedule).toHaveBeenCalledOnce()
})

it('offers only a schedule to an account that cannot run workflows', () => {
  render(dialog([{ key: 'machine', type: 'docker' }], false))
  expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual([
    expect.stringMatching(/^Schedule/),
    'Close'
  ])
  expect(screen.queryByText(/^Webhooks do not start/)).toBeNull()
})

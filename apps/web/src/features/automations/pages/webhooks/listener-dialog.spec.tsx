import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { updateWebhookListenerAction } from '@/server/orchestrator/automations/webhook-actions'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { WebhookListenerDialog } from './listener-dialog'
import type { ListenerMachines } from './listener-target'
import type { AutomationOption } from '@/shared/contracts/automation'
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
  it('keeps an open secret replacement bound to its original declaration after the workflow refreshes', async () => {
    vi.mocked(updateWebhookListenerAction).mockClear()
    const { rerender } = render(form(1), { wrapper: QueryClientWrapper })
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
})

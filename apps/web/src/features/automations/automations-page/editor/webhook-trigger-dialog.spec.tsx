import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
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

it('offers a schedule but no webhook for a workflow for containers', () => {
  render(dialog([{ key: 'machine', type: 'docker' }]), { wrapper: QueryClientWrapper })
  expect(screen.queryByRole('button', { name: /^Incoming webhook/ })).toBeNull()
  expect(screen.getByText('Webhooks do not start workflows for Docker containers')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /^Schedule/ }))
  expect(onSchedule).toHaveBeenCalledOnce()
})

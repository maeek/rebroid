import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AddTriggerDialog } from './webhook-trigger-dialog'
import type { AutomationOption } from '@/shared/contracts/automation'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({
  addWebhookListenerAction: vi.fn(),
  createWebhookAction: vi.fn()
}))

const dialog = (machineInputs: AutomationOption['machineInputs']) => (
  <AddTriggerDialog
    open
    onOpenChange={() => undefined}
    canWebhook
    onSchedule={() => undefined}
    workflow={{ id: 'w', name: 'Start server', machineInputs, description: null, tags: [], topLevelStepCount: 1 }}
    endpoints={[]}
    targets={[]}
    canStart={false}
    canSwitchProfile={false}
    dirty={false}
    onAdded={() => undefined}
  />
)

it('offers no trigger for a workflow for virtual machines', () => {
  const { rerender } = render(dialog([{ key: 'machine', type: 'android' }]))
  expect(screen.getByRole('button', { name: /^Schedule/ })).toBeVisible()
  rerender(dialog([{ key: 'machine', type: 'virtual-machine' }]))
  expect(screen.queryByRole('button', { name: /^Schedule/ })).toBeNull()
  expect(screen.getByText('Schedules, webhooks and shortcuts run workflows on devices.')).toBeVisible()
})

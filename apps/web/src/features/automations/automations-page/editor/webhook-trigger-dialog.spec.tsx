import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AddTriggerDialog } from './webhook-trigger-dialog'
import type { AutomationOption } from '@/shared/contracts/automation'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({
  addWebhookListenerAction: vi.fn(),
  createWebhookAction: vi.fn()
}))

const dialog = (runsOn: AutomationOption['runsOn']) => (
  <AddTriggerDialog
    open
    onOpenChange={() => undefined}
    canWebhook
    onSchedule={() => undefined}
    workflow={{ id: 'w', name: 'Start server', runsOn, description: null, tags: [], topLevelStepCount: 1 }}
    endpoints={[]}
    targets={[]}
    canStart={false}
    canSwitchProfile={false}
    dirty={false}
    onAdded={() => undefined}
  />
)

it('offers no trigger for a workflow that only virtual machines can run', () => {
  const { rerender } = render(dialog(['device']))
  expect(screen.getByRole('button', { name: /^Schedule/ })).toBeVisible()
  rerender(dialog(['virtual-machine']))
  expect(screen.queryByRole('button', { name: /^Schedule/ })).toBeNull()
  expect(screen.getByText('Schedules, webhooks and shortcuts run workflows on devices.')).toBeVisible()
})

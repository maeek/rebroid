import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AddTriggerDialog } from './webhook-trigger-dialog'
import type { AutomationOption } from '@/shared/contracts/automation'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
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
    workflow={{ id: 'w', name: 'Start server', machineInputs, description: null, tags: [], topLevelStepCount: 1 }}
    endpoints={[]}
    targets={[]}
    canStart={false}
    canSwitchProfile={false}
    dirty={false}
    onAdded={() => undefined}
  />
)

it('offers a schedule but no webhook for a workflow for virtual machines', () => {
  const { rerender } = render(dialog([{ key: 'machine', type: 'android' }]))
  expect(screen.getByRole('button', { name: /^Schedule/ })).toBeVisible()
  expect(screen.getByRole('button', { name: /^Incoming webhook/ })).toBeVisible()
  rerender(dialog([{ key: 'machine', type: 'virtual-machine' }]))
  expect(screen.queryByRole('button', { name: /^Incoming webhook/ })).toBeNull()
  expect(screen.getByText(/^Incoming webhooks run workflows on devices\./)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /^Schedule/ }))
  expect(onSchedule).toHaveBeenCalledOnce()
})

it('offers only a schedule to an account that cannot run workflows', () => {
  render(dialog([{ key: 'machine', type: 'virtual-machine' }], false))
  expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual([
    expect.stringMatching(/^Schedule/),
    'Close'
  ])
  expect(screen.queryByText(/^Incoming webhooks/)).toBeNull()
})

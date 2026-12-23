import { machineUnavailable } from '@rebroid/core/automation/schedule-skips'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { createAutomationTriggerAction } from '@/server/orchestrator/automations/automation-trigger-actions'
import { actionOk } from '@/shared/actions/action-result'
import { previewWorkflow } from '@/shared/testing/automation-preview'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { previewTrigger } from '../triggers/automation-triggers-preview'
import { WorkflowStartSection } from './workflow-starts'
import type { WorkflowStarts } from './types'
import type { AutomationTrigger } from '@/shared/contracts/automation'

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/automations/workflows/workflow',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-trigger-actions', () => ({
  createAutomationTriggerAction: vi.fn(),
  deleteAutomationTriggerAction: vi.fn(),
  runAutomationTriggerAction: vi.fn(),
  updateAutomationTriggerAction: vi.fn()
}))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({
  addWebhookListenerAction: vi.fn(),
  createWebhookAction: vi.fn()
}))

const machine = {
  kind: 'virtual-machine' as const,
  hostId: 'lab',
  hostName: 'Lab host',
  id: 'uuid',
  name: 'Build server',
  icon: null
}
const target = { kind: 'virtual-machine' as const, hostId: 'lab', uuid: 'uuid' }
const workflow = {
  ...previewWorkflow,
  inputRevision: 1,
  machineInputs: [{ key: 'machine', type: 'virtual-machine' as const }]
}
const schedule: AutomationTrigger = { ...previewTrigger, targetDeviceId: 'uuid', target }

const section = (schedules: AutomationTrigger[], webhooks: Partial<WorkflowStarts> = {}) => {
  const starts = {
    schedules,
    targets: [],
    machines: [machine],
    hostedMachines: [{ ...machine, description: 'Lab host' }],
    missing: {},
    endpoints: [],
    deliveries: [],
    latest: null,
    ...webhooks
  } as unknown as WorkflowStarts
  return render(
    <WorkflowStartSection
      workflow={workflow}
      starts={actionOk(starts)}
      canRun
      dirty={false}
    />,
    { wrapper: QueryClientWrapper }
  )
}

beforeEach(() => vi.clearAllMocks())

it('names the virtual machine of a schedule and says why its last tick was skipped', () => {
  const lastError = machineUnavailable.virtualMachineBusy
  section([{ ...schedule, lastRunAt: '2026-11-08T09:00:00Z', lastStatus: 'failed', lastRunId: null, lastError }])
  expect(screen.getByRole('link', { name: 'Build server' })).toHaveAttribute('href', '/machines/vm/lab/uuid')
  expect(screen.getByText('Last run did not start. Another run was active on the virtual machine.')).toBeVisible()
})

it('names the virtual machine of a webhook listener and says why its last delivery started nothing', () => {
  const listener = {
    id: 'listener',
    workflowId: workflow.id,
    target,
    targetDeviceId: 'uuid',
    startPolicy: 'require-running' as const,
    mappings: {},
    revision: 1,
    configuredSecrets: []
  }
  const outcome = {
    listenerId: 'listener',
    workflowId: workflow.id,
    target,
    targetDeviceId: 'uuid',
    status: 'unavailable' as const,
    reason: machineUnavailable.hostAway
  }
  const createdAt = '2026-11-08T09:00:00Z'
  section([], {
    endpoints: [
      { id: 'hook', name: 'Release', enabled: true, allowedMethods: ['POST'], expiresAt: null, listeners: [listener] }
    ],
    deliveries: [{ id: 'delivery', endpointId: 'hook', endpointName: 'Release', createdAt, outcomes: [outcome] }]
  })
  expect(screen.getByRole('link', { name: 'Build server' })).toHaveAttribute('href', '/machines/vm/lab/uuid')
  expect(screen.getByText('The host of the virtual machine was not connected.')).toBeVisible()
})

it('adds a schedule on a virtual machine from the Start node', async () => {
  vi.mocked(createAutomationTriggerAction).mockResolvedValue(actionOk(schedule))
  section([])
  expect(screen.getByText('Add a schedule or webhook to start this workflow automatically.')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Add trigger' }))
  const chooser = within(await screen.findByRole('dialog', { name: 'Add trigger' }))
  fireEvent.click(chooser.getByRole('button', { name: /^Schedule/ }))
  const form = within(await screen.findByRole('dialog', { name: 'New schedule' }))
  // The only machine of the workflow's type is chosen already.
  expect(form.getByRole('combobox', { name: /^Machine/ })).toHaveValue('Build server')
  fireEvent.click(form.getByRole('button', { name: 'Create schedule' }))
  await waitFor(() => expect(createAutomationTriggerAction).toHaveBeenCalledOnce())
  expect(createAutomationTriggerAction).toHaveBeenCalledWith(expect.objectContaining({ target }))
})

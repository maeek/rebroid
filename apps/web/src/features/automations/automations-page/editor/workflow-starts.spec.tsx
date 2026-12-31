import { runFailures } from '@rebroid/core/automation/run-failures'
import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { actionOk } from '@/shared/actions/action-result'
import { previewWorkflow } from '@/shared/testing/automation-preview'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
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
    reason: runFailures.hostAway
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

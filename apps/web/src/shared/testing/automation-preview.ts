import { AUTOMATION_API_VERSION, AUTOMATION_KIND, type WorkflowMachineInput } from '@rebroid/core/automation/definition'
import type {
  Automation,
  AutomationGridRow,
  AutomationOption,
  AutomationRun,
  AutomationRunEvent
} from '@/shared/contracts/automation'

const previewMachine: WorkflowMachineInput = { key: 'machine', type: 'android', required: true }

export const previewWorkflowOption: AutomationOption = {
  id: 'preview-workflow',
  name: 'Daily inventory check',
  description: null,
  machineInputs: [{ key: 'machine', type: 'android' }],
  tags: [],
  topLevelStepCount: 0
}

const { id, name, description, tags, machineInputs } = previewWorkflowOption
const previewSummary = {
  id,
  name,
  description,
  tags,
  machineInputs,
  ownerUserId: 'preview-owner',
  lastRunAt: null,
  lastRunId: null,
  lastStatus: 'never_run',
  lastError: null,
  createdAt: '2026-11-07T10:00:00Z',
  updatedAt: '2026-11-07T10:00:00Z'
} satisfies Omit<
  AutomationGridRow,
  'stepCount' | 'targetDeviceIds' | 'targetVirtualMachines' | 'targetContainerWorkspaces' | 'targetContainers'
>

export const previewWorkflowGridRow: AutomationGridRow = {
  ...previewSummary,
  stepCount: 0,
  targetDeviceIds: [],
  targetVirtualMachines: [],
  targetContainerWorkspaces: [],
  targetContainers: []
}

export const previewWorkflow: Automation = {
  ...previewSummary,
  definition: {
    apiVersion: AUTOMATION_API_VERSION,
    kind: AUTOMATION_KIND,
    metadata: { name: 'Daily inventory check' },
    spec: { inputs: [previewMachine], steps: [] }
  },
  yaml: ''
}

const previewRunDate = '2026-01-01T00:00:00.000Z'

/** A run by hand on a managed device that has not reported anything yet. */
export const previewRun = (overrides: Partial<AutomationRun> = {}): AutomationRun => ({
  id: 'run-1',
  automationId: 'automation-1',
  automationTriggerId: null,
  ownerUserId: 'owner-1',
  targetDeviceId: 'app-1',
  targetKind: 'managed',
  targetProfileMode: null,
  targetProfileName: null,
  trigger: 'manual',
  status: 'running',
  startedAt: null,
  completedAt: null,
  stepResults: [],
  error: null,
  createdAt: previewRunDate,
  updatedAt: previewRunDate,
  ...overrides
})

/** An event of `previewRun`. */
export const previewRunEvent = (overrides: Partial<AutomationRunEvent> = {}): AutomationRunEvent => ({
  id: 'event-1',
  runId: 'run-1',
  ownerUserId: 'owner-1',
  sequence: 1,
  type: 'heartbeat',
  stepId: null,
  parentStepId: null,
  message: '',
  data: {},
  createdAt: previewRunDate,
  ...overrides
})

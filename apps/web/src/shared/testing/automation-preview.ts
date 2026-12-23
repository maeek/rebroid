import { AUTOMATION_API_VERSION, AUTOMATION_KIND, type WorkflowMachineInput } from '@rebroid/core/automation/definition'
import type { Automation, AutomationGridRow, AutomationOption } from '@/shared/contracts/automation'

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
} satisfies Omit<AutomationGridRow, 'stepCount' | 'targetDeviceIds' | 'targetVirtualMachines' | 'targetContainers'>

export const previewWorkflowGridRow: AutomationGridRow = {
  ...previewSummary,
  stepCount: 0,
  targetDeviceIds: [],
  targetVirtualMachines: [],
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

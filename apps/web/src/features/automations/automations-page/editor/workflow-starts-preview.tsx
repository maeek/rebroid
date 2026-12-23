import { actionOk } from '@/shared/actions/action-result'
import { applicationPreview } from '@/shared/testing/application-preview'
import { previewWorkflow } from '@/shared/testing/automation-preview'
import { toTriggerApplication } from '../triggers/automation-trigger-resource-options'
import { previewTrigger } from '../triggers/automation-triggers-preview'
import { AutomationEditorPage } from './automation-editor-page'
import type { WorkflowStarts } from './types'

const previewWorkflowStarts: WorkflowStarts = {
  schedules: [{ ...previewTrigger, nextRunAt: '2026-11-08T08:00:00Z' }],
  targets: [
    toTriggerApplication(applicationPreview),
    { kind: 'external', id: 'lab-phone', name: 'Lab B', transport: 'tcp', verified: true }
  ],
  hostedMachines: [],
  missing: {},
  machines: [{ kind: 'managed', id: applicationPreview.id, name: applicationPreview.name }],
  endpoints: [
    {
      id: 'release',
      name: 'Release published',
      enabled: true,
      expiresAt: null,
      allowedMethods: ['POST'],
      affectedWorkflows: [previewWorkflow.name, 'Deploy build'],
      listeners: [
        {
          id: 'release-listener',
          workflowId: previewWorkflow.id,
          targetDeviceId: 'lab-phone',
          target: { kind: 'device', id: 'lab-phone' },
          startPolicy: 'require-running',
          mappings: { version: '/release/tag' },
          revision: 1,
          configuredSecrets: [],
          needsReview: true
        }
      ]
    }
  ],
  deliveries: [
    {
      endpointId: 'release',
      endpointName: 'Release published',
      id: 'delivery',
      createdAt: '2026-11-07T10:00:00Z',
      outcomes: [
        {
          listenerId: 'release-listener',
          workflowId: previewWorkflow.id,
          targetDeviceId: 'lab-phone',
          status: 'workflow_changed'
        }
      ]
    }
  ],
  latest: {
    id: 'morning-run',
    trigger: 'schedule',
    status: 'failed',
    targetDeviceId: applicationPreview.id,
    automationTriggerId: previewTrigger.id,
    createdAt: '2026-11-07T09:00:00Z',
    stepResults: [
      {
        stepId: 'wake',
        status: 'success',
        startedAt: '2026-11-07T09:00:01.000Z',
        completedAt: '2026-11-07T09:00:01.420Z'
      },
      {
        stepId: 'wait_for_sign_in',
        status: 'failed',
        startedAt: '2026-11-07T09:00:01.500Z',
        completedAt: '2026-11-07T09:00:31.500Z'
      }
    ]
  },
  failedStep: 'wait_for_sign_in',
  schedulerTimeZone: 'Europe/Warsaw',
  canStart: true,
  canSwitchProfile: true
}
export function WorkflowStartsPreview({ empty = false }: { empty?: boolean }) {
  const workflow = {
    ...previewWorkflow,
    inputRevision: 1,
    definition: {
      ...previewWorkflow.definition,
      spec: {
        ...previewWorkflow.definition.spec,
        inputs: [...(previewWorkflow.definition.spec.inputs ?? []), { key: 'version', type: 'text' as const }],
        steps: [
          { id: 'wake', uses: 'android.viewerCommand', with: { command: 'wake' } },
          { id: 'wait_for_sign_in', uses: 'flow.wait', with: { durationMs: 1000 } },
          { id: 'report', uses: 'debug.log', with: { message: 'Signed in' } }
        ]
      }
    }
  }
  return (
    <AutomationEditorPage
      initialAutomation={workflow}
      starts={actionOk(
        empty
          ? { ...previewWorkflowStarts, schedules: [], endpoints: [], deliveries: [], latest: null }
          : previewWorkflowStarts
      )}
      canRun
      canUseAi={false}
      canManageAi={false}
      initialCommands={[]}
      machineTypes={['android']}
    />
  )
}

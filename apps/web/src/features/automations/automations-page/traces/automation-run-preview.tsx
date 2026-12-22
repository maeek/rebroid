import { applicationPreview } from '@/shared/testing/application-preview'
import { previewWorkflow } from '@/shared/testing/automation-preview'
import { AutomationTracesPage } from './automation-traces-page'
import type { AutomationRun } from '@/shared/contracts/automation'
const run: AutomationRun = {
  id: 'preview-run',
  automationId: 'preview-workflow',
  automationTriggerId: null,
  ownerUserId: 'preview-owner',
  targetDeviceId: 'preview-app',
  targetKind: 'managed',
  targetProfileMode: 'persistent',
  targetProfileName: 'default',
  trigger: 'manual',
  status: 'failed',
  startedAt: '2026-11-07T10:00:00Z',
  completedAt: '2026-11-07T10:01:00Z',
  createdAt: '2026-11-07T10:00:00Z',
  updatedAt: '2026-11-07T10:01:00Z',
  error: 'Target app did not finish starting.',
  failureRequestId: 'preview-authorization-request',
  stepResults: [
    {
      stepId: 'launch',
      uses: 'android.launchPackage',
      status: 'failed',
      startedAt: '2026-11-07T10:00:00Z',
      completedAt: '2026-11-07T10:01:00Z',
      output: null,
      error: 'Android boot timed out.'
    }
  ]
}
const largeRun: AutomationRun = {
  ...run,
  stepResults: [
    ...Array.from({ length: 999 }, (_, index) => ({
      ...run.stepResults[0],
      stepId: `check-${index + 1}`,
      uses: 'debug.log',
      status: 'success' as const,
      error: null
    })),
    ...run.stepResults
  ]
}

export const AutomationRunPreview = ({ large = false }: { large?: boolean }) => (
  <AutomationTracesPage
    applications={[{ kind: 'managed', id: applicationPreview.id, name: applicationPreview.name }]}
    automation={previewWorkflow}
    runs={[]}
    initialRun={large ? largeRun : run}
    selectedRunId={run.id}
  />
)

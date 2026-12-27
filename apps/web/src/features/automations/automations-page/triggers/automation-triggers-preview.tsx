import { machineUnavailable } from '@rebroid/core/automation/schedule-skips'
import { applicationPreview } from '@/shared/testing/application-preview'
import { previewWorkflowOption } from '@/shared/testing/automation-preview'
import { AutomationTriggersPage } from './automation-triggers-page'
import type { AutomationTrigger } from '@/shared/contracts/automation'

export const previewTrigger: AutomationTrigger = {
  id: 'preview-trigger',
  name: 'Morning inventory',
  description: 'Check stock levels before the morning shift.',
  ownerUserId: 'preview-owner',
  automationId: previewWorkflowOption.id,
  targetDeviceId: applicationPreview.id,
  target: { kind: 'device', id: applicationPreview.id },
  profileMode: 'persistent',
  profileName: 'default',
  enabled: true,
  tags: [{ name: 'nightly', color: '#64748b' }],
  triggerType: 'schedule',
  triggerConfig: { cronExpression: '0 9 * * *', startPolicy: 'start-if-needed' },
  lastRunAt: null,
  lastRunId: null,
  nextRunAt: '2026-11-08T09:00:00Z',
  lastStatus: 'never_run',
  lastError: null,
  createdAt: '2026-11-07T10:00:00Z',
  updatedAt: '2026-11-07T10:00:00Z'
}
const applications = [applicationPreview, { ...applicationPreview, id: 'reports-app', name: 'Reports worker' }]
const machine = {
  kind: 'virtual-machine' as const,
  hostId: 'lab',
  hostName: 'Lab host',
  id: 'build-server',
  name: 'Build server',
  icon: 'debian'
}
const machineTrigger: AutomationTrigger = {
  ...previewTrigger,
  id: 'machine-trigger',
  name: 'Nightly restart',
  description: 'Restart the build server every night.',
  automationId: 'machine-workflow',
  targetDeviceId: machine.id,
  target: { kind: 'virtual-machine', hostId: machine.hostId, uuid: machine.id },
  profileMode: null,
  profileName: null,
  triggerConfig: { cronExpression: '0 3 * * *' },
  lastRunAt: '2026-11-07T03:00:00Z',
  lastSkippedAt: '2026-11-07T03:00:00Z',
  lastStatus: 'failed',
  lastError: machineUnavailable.hostAway
}

/** The schedules page. `machines` adds a workflow for virtual machines with a schedule whose last tick was skipped. */
export const AutomationTriggersPreview = ({
  empty = false,
  machines = false
}: {
  empty?: boolean
  machines?: boolean
}) => {
  const schedules = machines ? [previewTrigger, machineTrigger] : [previewTrigger]
  const items = empty ? [] : schedules
  return (
    <AutomationTriggersPage
      canRun
      machines={[...applications.map(({ id, name }) => ({ kind: 'managed' as const, id, name })), machine]}
      targetApps={applications}
      hostedMachines={machines ? [{ ...machine, description: machine.hostName }] : []}
      initialAutomations={[
        {
          ...previewWorkflowOption,
          description: 'Read stock levels and report shortages.',
          tags: [{ name: 'inventory', color: '#2563eb' }]
        },
        {
          ...previewWorkflowOption,
          id: 'warehouse-workflow',
          description: 'Reconcile warehouse inventory before opening.'
        },
        ...(machines
          ? [
              {
                ...previewWorkflowOption,
                id: 'machine-workflow',
                name: 'Restart the build server',
                machineInputs: [{ key: 'machine', type: 'virtual-machine' as const }]
              }
            ]
          : [])
      ]}
      triggersPage={{
        items,
        total: items.length,
        page: 1,
        pageSize: 20,
        facets: { tags: ['nightly', 'smoke'], targetDeviceIds: [applicationPreview.id] }
      }}
      gridQuery={{}}
    />
  )
}

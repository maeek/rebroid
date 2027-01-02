import { ScheduledTasksPage } from './scheduled-tasks-page'
import type { ScheduledTask, ScheduledTaskAction } from '@/shared/contracts/scheduled-task'

const schedulerPreviewActions: ScheduledTaskAction[] = [
  {
    type: 'clean_orphaned_apk_files',
    label: 'Clean orphaned APK files',
    description: 'Remove incomplete transfers and APK files without upload records.',
    capability: 'feature.android',
    runsOn: 'own'
  },
  {
    type: 'clean_runtime_logs',
    label: 'Clean runtime logs',
    description: 'Remove expired runtime log files.',
    capability: 'feature.android',
    runsOn: 'own'
  },
  {
    type: 'prune_images',
    label: 'Prune images',
    description: 'Remove unused Docker images.',
    capability: 'feature.docker',
    runsOn: 'docker-hosts',
    defaultHosts: 'own'
  },
  {
    type: 'prune_all',
    label: 'Full cleanup',
    description: 'Remove unused Docker resources.',
    capability: 'feature.docker',
    runsOn: 'docker-hosts',
    defaultHosts: 'own'
  }
]

const previewNames = new Map([
  ['prune_images', 'Prune Docker images'],
  ['prune_all', 'Full Docker cleanup']
])
const previewSchedules = ['0 2 * * *', '0 4 * * 0', '0 3 * * *', '0 5 1 * *']

const schedulerPreviewTasks: ScheduledTask[] = [
  ...schedulerPreviewActions.map((action, index): ScheduledTask => ({
    id: `task-${index}`,
    name: previewNames.get(action.type) ?? action.label,
    actionType: action.type,
    enabled: index < 3,
    kind: 'predefined',
    predefinedKey: action.type,
    cronExpression: previewSchedules[index],
    payload: null,
    lastRunAt: index === 0 ? '2026-11-07T02:00:00.000Z' : null,
    nextRunAt: index < 3 ? '2026-11-08T02:00:00.000Z' : null,
    lastStatus: index === 0 ? 'success' : 'never_run',
    lastError: null,
    createdAt: '2026-11-01T12:00:00.000Z',
    updatedAt: '2026-11-07T12:00:00.000Z'
  })),
  {
    id: 'custom-cleanup',
    name: 'Weekend image cleanup',
    actionType: 'prune_images',
    enabled: false,
    kind: 'custom',
    predefinedKey: null,
    cronExpression: '0 4 * * 0',
    payload: { danglingOnly: false },
    lastRunAt: '2026-11-07T04:00:00.000Z',
    nextRunAt: null,
    lastStatus: 'failed',
    lastError: 'Docker is temporarily unavailable. Check the service connection before retrying.',
    createdAt: '2026-11-01T12:00:00.000Z',
    updatedAt: '2026-11-07T04:00:00.000Z'
  }
]

export const ScheduledTasksPreview = () => (
  <ScheduledTasksPage
    initialActions={schedulerPreviewActions}
    initialTasks={schedulerPreviewTasks}
  />
)

const previewMachineUuids = ['a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000ff']

/** Power tasks for a listed machine and one the host no longer lists. */
export const ScheduledTasksMachinesPreview = () => (
  <ScheduledTasksPage
    initialActions={[
      ...schedulerPreviewActions,
      {
        type: 'start_virtual_machine',
        label: 'Start virtual machine',
        description: 'Start a chosen virtual machine.',
        capability: 'feature.virtual-machines',
        runsOn: 'machine'
      },
      {
        type: 'shut_down_virtual_machine',
        label: 'Shut down virtual machine',
        description: 'Ask a chosen virtual machine to shut down.',
        capability: 'feature.virtual-machines',
        runsOn: 'machine'
      }
    ]}
    initialTasks={[
      ...schedulerPreviewTasks.slice(0, 2),
      ...(['start_virtual_machine', 'shut_down_virtual_machine'] as const).map((actionType, index): ScheduledTask => ({
        ...schedulerPreviewTasks[0],
        id: `machine-${index}`,
        name: index === 0 ? 'Start the build machine' : 'Shut down the old machine',
        actionType,
        kind: 'custom',
        predefinedKey: null,
        cronExpression: index === 0 ? '0 7 * * 1-5' : '0 20 * * 1-5',
        payload: { hostId: 'local', uuid: previewMachineUuids[index] }
      }))
    ]}
  />
)

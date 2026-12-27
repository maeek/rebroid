import { Inject, Injectable } from '@nestjs/common';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { withRetention } from '../../../scheduled-tasks/contracts/scheduled-task-retention-payload';
import {
  ANDROID_APPS_RUNTIME_LOG_MAINTENANCE,
  type AndroidAppsRuntimeLogMaintenancePort,
} from '../../contracts/android-apps-runtime-log-maintenance.port';

const cleanRuntimeLogsAction = 'clean_runtime_logs';

@Injectable()
export class AndroidAppsScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    @Inject(ANDROID_APPS_RUNTIME_LOG_MAINTENANCE)
    logs: AndroidAppsRuntimeLogMaintenancePort,
  ) {
    registry.register({
      type: cleanRuntimeLogsAction,
      label: 'Clean runtime logs',
      description: 'Remove old orchestrator runtime log files.',
      capability: 'feature.android',
      ...withRetention(30, (days) => logs.cleanup(days)),
      predefined: [
        {
          key: 'clean-runtime-logs',
          name: 'Clean runtime logs',
          enabled: true,
          cronExpression: '0 4 * * 0',
          payload: { retentionDays: 30 },
        },
      ],
    });
  }
}

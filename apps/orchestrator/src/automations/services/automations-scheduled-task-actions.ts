import { Inject, Injectable } from '@nestjs/common';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../scheduled-tasks/contracts/scheduled-task-actions.port';
import {
  cutoffDaysAgo,
  withRetention,
} from '../../scheduled-tasks/contracts/scheduled-task-retention-payload';
import {
  WORKFLOW_HISTORY_MAINTENANCE,
  type WorkflowHistoryMaintenancePort,
} from '../contracts/workflow-history-maintenance.port';

const cleanWorkflowHistoryAction = 'clean_workflow_history';
const defaultRetentionDays = 7;

@Injectable()
export class AutomationsScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    @Inject(WORKFLOW_HISTORY_MAINTENANCE)
    history: WorkflowHistoryMaintenancePort,
  ) {
    registry.register({
      type: cleanWorkflowHistoryAction,
      label: 'Clean workflow history',
      description:
        'Remove finished workflow runs and their step results and events after the retention period.',
      capability: 'feature.workflows',
      ...withRetention(defaultRetentionDays, (days) =>
        history.pruneWorkflowHistory(cutoffDaysAgo(days)),
      ),
      predefined: [
        {
          key: 'clean-workflow-history',
          name: 'Workflow history retention',
          enabled: true,
          cronExpression: '30 2 * * *',
          payload: null,
        },
      ],
    });
  }
}

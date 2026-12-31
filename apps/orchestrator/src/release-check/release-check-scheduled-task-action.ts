import { Inject, Injectable } from '@nestjs/common';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../scheduled-tasks/contracts/scheduled-task-actions.port';
import { ReleaseCheckService } from './release-check.service';

@Injectable()
export class ReleaseCheckScheduledTaskAction {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    releases: ReleaseCheckService,
  ) {
    registry.register({
      type: 'check_rebroid_release',
      label: 'Check for a new Rebroid release',
      description:
        'Ask GitHub whether there is a newer release of Rebroid, and tell administrators in the sidebar. Nothing is downloaded or updated.',
      run: () => releases.checkOnSchedule(),
      runAfterStart: true,
      waitsForSetup: true,
      predefined: [
        {
          key: 'check-rebroid-release',
          name: 'Check for a new Rebroid release',
          enabled: true,
          cronExpression: '40 4 * * *',
          payload: null,
        },
      ],
    });
  }
}

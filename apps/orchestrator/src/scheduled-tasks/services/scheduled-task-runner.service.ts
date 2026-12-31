import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { nextCronRun } from '../../common/cron-schedule';
import { getErrorMessage } from '../../common/error-message';
import { publicFailureMessage } from '../../common/errors/public-failure-message';
import { ScheduledTaskLastStatus } from '../entities/scheduled-task.entity';
import { requireScheduledTaskPayload } from '../persistence/scheduled-task-payload';
import { ScheduledTasksRepository } from '../persistence/scheduled-tasks.repository';
import {
  ScheduledTaskActionsService,
  isActionUnavailableError,
} from './scheduled-task-actions.service';
import {
  ScheduledTaskCronRegistryService,
  type ScheduledTaskTick,
} from './scheduled-task-cron-registry.service';

@Injectable()
export class ScheduledTaskRunnerService {
  private readonly logger = new Logger(ScheduledTaskRunnerService.name);
  private readonly runningTasks = new Set<string>();

  constructor(
    private readonly tasks: ScheduledTasksRepository,
    private readonly actions: ScheduledTaskActionsService,
    private readonly registry: ScheduledTaskCronRegistryService,
  ) {}

  async runTask(
    id: string,
    tick?: ScheduledTaskTick,
    expectedAction?: string,
    startedByUserId?: string,
  ) {
    if (this.runningTasks.has(id)) {
      if (!tick)
        throw new ConflictException(
          'This maintenance task is already running.',
        );
      return;
    }

    if (tick && !tick.isCurrent()) return;
    this.runningTasks.add(id);
    try {
      const task = await this.tasks.findById(id);
      if (!task) {
        this.registry.unregisterTask(id);
        if (!tick)
          throw new NotFoundException(`Scheduled task "${id}" was not found.`);
        return;
      }
      if (expectedAction !== undefined && task.actionType !== expectedAction) {
        throw new ConflictException('The scheduled task action changed.');
      }
      if (
        tick &&
        (!tick.isCurrent() ||
          !task.enabled ||
          this.actions.isHeldBySetup(task.actionType) ||
          task.cronExpression !== tick.cronExpression)
      ) {
        return;
      }

      let lastStatus: ScheduledTaskLastStatus = ScheduledTaskLastStatus.Success;
      let lastError: string | null = null;
      try {
        await this.actions.run(
          task.actionType,
          requireScheduledTaskPayload(task.payloadJson),
          task.name,
          startedByUserId,
        );
      } catch (error) {
        // A gated action with its feature off: cron stays silent, Run now fails.
        if (isActionUnavailableError(error)) {
          if (tick) return;
          throw error;
        }
        lastStatus = ScheduledTaskLastStatus.Failed;
        lastError = publicFailureMessage(error);
        this.logger.warn(
          `Scheduled task "${task.name}" (${task.id}) failed: ${getErrorMessage(error)}`,
        );
      }
      await this.tasks.recordRunResult(id, {
        lastStatus,
        lastError,
        lastRunAt: new Date(),
      });
      const current = await this.tasks.findById(id);
      if (current) {
        await this.tasks.updateNextRun(
          current,
          current.enabled ? nextCronRun(current.cronExpression) : null,
        );
      }
    } finally {
      this.runningTasks.delete(id);
    }
  }
}

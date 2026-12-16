import { Injectable } from '@nestjs/common';
import {
  nextCronRun,
  normalizeCronExpression,
} from '../../common/cron-schedule';
import {
  ScheduledTaskKind,
  ScheduledTaskLastStatus,
} from '../entities/scheduled-task.entity';
import { ScheduledTasksRepository } from '../persistence/scheduled-tasks.repository';
import { ScheduledTaskActionsService } from './scheduled-task-actions.service';

@Injectable()
export class ScheduledTaskPredefinedSeederService {
  constructor(
    private readonly tasks: ScheduledTasksRepository,
    private readonly actions: ScheduledTaskActionsService,
  ) {}

  async ensurePredefinedTasks() {
    await this.tasks.retireApkUploadCleanup();
    const predefinedTasks = this.actions.predefinedTasks();
    const existingTasks = await this.tasks.findByPredefinedKeys(
      predefinedTasks.map((task) => task.key),
    );
    const existingKeys = new Set(
      existingTasks.map((task) => task.predefinedKey),
    );

    for (const predefined of predefinedTasks) {
      if (existingKeys.has(predefined.key)) {
        continue;
      }

      const cronExpression = normalizeCronExpression(predefined.cronExpression);
      const payload = this.actions.normalizePayload(
        predefined.actionType,
        predefined.payload,
        { allowDisabled: true },
      );
      await this.tasks.save(
        this.tasks.create({
          name: predefined.name,
          enabled: predefined.enabled,
          kind: ScheduledTaskKind.Predefined,
          predefinedKey: predefined.key,
          cronExpression,
          actionType: predefined.actionType,
          payloadJson: payload ? JSON.stringify(payload) : null,
          lastStatus: ScheduledTaskLastStatus.NeverRun,
          lastRunAt: null,
          lastError: null,
          nextRunAt: predefined.enabled ? nextCronRun(cronExpression) : null,
        }),
      );
    }
  }
}

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type {
  CreateScheduledTask,
  ScheduledTask as ScheduledTaskAnswer,
  UpdateScheduledTask,
} from '@rebroid/core/contracts/scheduled-tasks';
import {
  nextCronRun,
  normalizeCronExpression,
} from '../../common/cron-schedule';
import {
  ScheduledTask,
  ScheduledTaskKind,
  ScheduledTaskLastStatus,
} from '../entities/scheduled-task.entity';
import {
  readScheduledTaskPayload,
  requireScheduledTaskPayload,
} from '../persistence/scheduled-task-payload';
import { ScheduledTasksRepository } from '../persistence/scheduled-tasks.repository';
import { ScheduledTaskActionsService } from './scheduled-task-actions.service';
import { ScheduledTaskCronRegistryService } from './scheduled-task-cron-registry.service';
import { ScheduledTaskPredefinedSeederService } from './scheduled-task-predefined-seeder.service';
import { ScheduledTaskRunnerService } from './scheduled-task-runner.service';
import { getErrorMessage } from '../../common/error-message';

const toIso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

/**
 * The stored date changes only when a task runs. It stays in the past when the
 * orchestrator was off at that time, or the feature of the task was.
 */
const upcomingRun = ({
  enabled,
  nextRunAt,
  cronExpression,
}: Pick<ScheduledTask, 'enabled' | 'nextRunAt' | 'cronExpression'>) =>
  enabled && nextRunAt && new Date(nextRunAt).getTime() < Date.now()
    ? nextCronRun(cronExpression)
    : nextRunAt;

/** By then the hosts with an agent have connected. */
const afterStartMs = 60_000;

@Injectable()
export class ScheduledTasksService
  implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ScheduledTasksService.name);
  private afterStart?: NodeJS.Timeout;
  private startedLongAgo = false;
  private stopWaitingForSetup?: () => void;

  constructor(
    private readonly tasks: ScheduledTasksRepository,
    private readonly actions: ScheduledTaskActionsService,
    private readonly cronRegistry: ScheduledTaskCronRegistryService,
    private readonly predefinedSeeder: ScheduledTaskPredefinedSeederService,
    private readonly runner: ScheduledTaskRunnerService,
  ) {}

  async onModuleInit() {
    await this.predefinedSeeder.ensurePredefinedTasks();
    for (const task of await this.tasks.findAll()) {
      this.registerTask(task);
    }
  }

  onApplicationBootstrap() {
    this.afterStart = setTimeout(() => {
      this.startedLongAgo = true;
      this.followStart();
    }, afterStartMs);
    this.afterStart.unref();
    // Until then the timer above finds the setup done.
    this.stopWaitingForSetup = this.actions.onSetupDone(() => {
      if (this.startedLongAgo) this.followStart();
    });
  }

  onModuleDestroy() {
    clearTimeout(this.afterStart);
    this.stopWaitingForSetup?.();
  }

  private followStart() {
    this.runAfterStart().catch((error: unknown) =>
      this.logger.warn(
        `The tasks that follow a start could not run: ${getErrorMessage(error)}`,
      ),
    );
  }

  /** As if their time had come, so one that is off or whose feature is off stays quiet. */
  private async runAfterStart() {
    for (const { id, actionType, cronExpression } of await this.tasks.findAll())
      if (this.actions.runsAfterStart(actionType))
        await this.runner.runTask(id, {
          cronExpression,
          isCurrent: () => true,
        });
  }

  listActions() {
    return this.actions.listActions();
  }

  async list() {
    return (await this.tasks.listForDisplay())
      .filter((task) => this.actions.isListed(task.actionType))
      .map(this.toDto);
  }

  async get(id: string) {
    return this.toDto(await this.getEntity(id));
  }

  async create(dto: CreateScheduledTask) {
    const cronExpression = normalizeCronExpression(dto.cronExpression);
    const actionType = dto.actionType;
    const payload = this.actions.normalizePayload(
      actionType,
      dto.payload ? { ...dto.payload } : dto.payload,
    );
    const task = this.tasks.create({
      name: dto.name.trim(),
      enabled: dto.enabled ?? true,
      kind: ScheduledTaskKind.Custom,
      predefinedKey: null,
      cronExpression,
      actionType,
      payloadJson: payload ? JSON.stringify(payload) : null,
      lastStatus: ScheduledTaskLastStatus.NeverRun,
      lastRunAt: null,
      lastError: null,
      nextRunAt: dto.enabled === false ? null : nextCronRun(cronExpression),
    });
    const saved = await this.tasks.save(task);
    this.registerTask(saved);
    return this.toDto(saved);
  }

  async update(id: string, dto: UpdateScheduledTask, expectedAction?: string) {
    if (
      dto.payload !== undefined &&
      dto.name === undefined &&
      dto.enabled === undefined &&
      dto.cronExpression === undefined &&
      dto.actionType === undefined
    ) {
      const task = await this.getEntity(id);
      this.checkExpectedAction(task, expectedAction);
      const payload = this.actions.normalizePayload(
        task.actionType,
        dto.payload ? { ...dto.payload } : null,
      );
      const result = await this.tasks.updatePayload(
        id,
        task.actionType,
        payload ? JSON.stringify(payload) : null,
      );
      const current = await this.getEntity(id);
      if (!result.affected) {
        throw new ConflictException('The scheduled task action changed.');
      }
      return this.toDto(current);
    }
    const saved = await this.tasks.updateConfiguration(id, (current) => {
      this.checkExpectedAction(current, expectedAction);
      const cronExpression =
        dto.cronExpression === undefined
          ? current.cronExpression
          : normalizeCronExpression(dto.cronExpression);
      const actionType = dto.actionType ?? current.actionType;
      const enabled = dto.enabled ?? current.enabled;
      let payloadJson: string | null | undefined;
      if (dto.payload !== undefined || dto.actionType !== undefined) {
        const payload = this.actions.normalizePayload(
          actionType,
          dto.payload === undefined
            ? requireScheduledTaskPayload(current.payloadJson)
            : dto.payload && { ...dto.payload },
        );
        payloadJson = payload ? JSON.stringify(payload) : null;
      }

      return {
        name: dto.name?.trim(),
        enabled: dto.enabled,
        cronExpression:
          dto.cronExpression === undefined ? undefined : cronExpression,
        actionType: dto.actionType,
        payloadJson,
        nextRunAt: enabled ? nextCronRun(cronExpression) : null,
      };
    });
    if (!saved) {
      throw new NotFoundException(`Scheduled task "${id}" was not found.`);
    }
    this.registerTask(saved);
    return this.toDto(saved);
  }

  async remove(id: string, expectedAction?: string) {
    const task = await this.getEntity(id);
    this.checkExpectedAction(task, expectedAction);
    if (task.kind === ScheduledTaskKind.Predefined) {
      throw new BadRequestException(
        'Predefined scheduled tasks cannot be deleted.',
      );
    }
    const removed = this.toDto(task);
    if (expectedAction !== undefined) {
      const result = await this.tasks.deleteMatchingAction(id, task.actionType);
      if (!result.affected)
        throw new ConflictException('The scheduled task action changed.');
    } else {
      await this.tasks.remove(task);
    }
    this.cronRegistry.unregisterTask(id);
    return removed;
  }

  async runNow(id: string, expectedAction?: string, startedByUserId?: string) {
    await this.runner.runTask(id, undefined, expectedAction, startedByUserId);
    return this.get(id);
  }

  private checkExpectedAction(task: ScheduledTask, expectedAction?: string) {
    if (expectedAction !== undefined && task.actionType !== expectedAction) {
      throw new ConflictException('The scheduled task action changed.');
    }
  }

  private async getEntity(id: string) {
    const task = await this.tasks.findById(id);
    if (!task) {
      throw new NotFoundException(`Scheduled task "${id}" was not found.`);
    }
    return task;
  }

  private registerTask(task: ScheduledTask) {
    this.cronRegistry.registerTask(task, (tick) => {
      void this.runner.runTask(task.id, tick).catch((error: unknown) => {
        this.logger.error(
          `Could not execute scheduled task "${task.id}": ${getErrorMessage(error)}`,
        );
      });
    });
  }

  private toDto(task: ScheduledTask): ScheduledTaskAnswer {
    return {
      id: task.id,
      name: task.name,
      enabled: task.enabled,
      kind: task.kind,
      predefinedKey: task.predefinedKey,
      cronExpression: task.cronExpression,
      actionType: task.actionType,
      payload: readScheduledTaskPayload(task.payloadJson) ?? null,
      lastRunAt: toIso(task.lastRunAt),
      nextRunAt: toIso(upcomingRun(task)),
      lastStatus: task.lastStatus,
      lastError: task.lastError,
      createdAt: toIso(task.createdAt) ?? new Date().toISOString(),
      updatedAt: toIso(task.updatedAt) ?? new Date().toISOString(),
    };
  }
}

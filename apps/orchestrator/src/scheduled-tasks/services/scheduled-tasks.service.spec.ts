import { BadRequestException } from '@nestjs/common';
import {
  ScheduledTask,
  ScheduledTaskActionType,
  ScheduledTaskKind,
  ScheduledTaskLastStatus,
} from '../entities/scheduled-task.entity';
import { ScheduledTasksRepository } from '../persistence/scheduled-tasks.repository';
import { ScheduledTaskActionsService } from './scheduled-task-actions.service';
import { ScheduledTaskCronRegistryService } from './scheduled-task-cron-registry.service';
import { ScheduledTaskPredefinedSeederService } from './scheduled-task-predefined-seeder.service';
import { ScheduledTaskRunnerService } from './scheduled-task-runner.service';
import { ScheduledTasksService } from './scheduled-tasks.service';

const task = (patch: Partial<ScheduledTask> = {}): ScheduledTask => ({
  id: 'task-1',
  name: 'Nightly cleanup',
  enabled: true,
  kind: ScheduledTaskKind.Custom,
  predefinedKey: null,
  cronExpression: '0 3 * * *',
  actionType: ScheduledTaskActionType.CleanOrphanedApkFiles,
  payloadJson: null,
  lastRunAt: null,
  nextRunAt: null,
  lastStatus: ScheduledTaskLastStatus.NeverRun,
  lastError: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...patch,
});

const createService = ({
  repository = {},
  cron = {},
  actions = {},
  seeder = {},
}: {
  repository?: Partial<ScheduledTasksRepository>;
  cron?: Partial<ScheduledTaskCronRegistryService>;
  actions?: Partial<ScheduledTaskActionsService>;
  seeder?: Partial<ScheduledTaskPredefinedSeederService>;
} = {}) => {
  const tasks = {
    create: jest.fn((value: Partial<ScheduledTask>) => task(value)),
    save: jest.fn(async (value: ScheduledTask) => value),
    findAll: jest.fn(async () => []),
    listForDisplay: jest.fn(async () => []),
    findById: jest.fn(async () => task()),
    findByPredefinedKeys: jest.fn(async () => []),
    remove: jest.fn(async (value: ScheduledTask) => value),
    ...repository,
  } as unknown as ScheduledTasksRepository;
  const taskActions = {
    listActions: jest.fn(() => []),
    normalizePayload: jest.fn((_type, payload) => payload ?? null),
    run: jest.fn(async () => ({})),
    onSetupDone: jest.fn(() => () => true),
    ...actions,
  } as unknown as ScheduledTaskActionsService;
  const cronRegistry = {
    registerTask: jest.fn(),
    unregisterTask: jest.fn(),
    ...cron,
  } as unknown as ScheduledTaskCronRegistryService;
  const predefinedSeeder = {
    ensurePredefinedTasks: jest.fn(async () => undefined),
    ...seeder,
  } as unknown as ScheduledTaskPredefinedSeederService;
  const taskRunner = {
    runTask: jest.fn(async () => undefined),
  } as unknown as ScheduledTaskRunnerService;
  return {
    service: new ScheduledTasksService(
      tasks,
      taskActions,
      cronRegistry,
      predefinedSeeder,
      taskRunner,
    ),
    tasks,
    taskActions,
    cronRegistry,
    taskRunner,
  };
};

describe('ScheduledTasksService', () => {
  it('lists the coming run of a task that missed the stored one', async () => {
    const later = new Date(Date.now() + 60 * 60_000);
    const { service } = createService({
      repository: {
        listForDisplay: jest.fn(async () => [
          task({ nextRunAt: new Date('2026-01-01T03:00:00.000Z') }),
          task({ nextRunAt: later }),
        ]),
      },
      actions: { isListed: jest.fn(() => true) },
    });

    const [missed, planned] = await service.list();
    expect(Date.parse(missed.nextRunAt ?? '')).toBeGreaterThan(Date.now());
    expect(planned.nextRunAt).toBe(later.toISOString());
  });

  it('creates an enabled cron task and registers it', async () => {
    const { service, tasks, cronRegistry, taskActions } = createService();

    await expect(
      service.create({
        name: '  Nightly cleanup  ',
        enabled: true,
        cronExpression: '0 3 * * *',
        actionType: ScheduledTaskActionType.PruneImages,
        payload: { danglingOnly: false },
      }),
    ).resolves.toMatchObject({
      name: 'Nightly cleanup',
      enabled: true,
      actionType: ScheduledTaskActionType.PruneImages,
      payload: { danglingOnly: false },
      lastStatus: ScheduledTaskLastStatus.NeverRun,
    });

    expect(taskActions.normalizePayload).toHaveBeenCalledWith(
      ScheduledTaskActionType.PruneImages,
      { danglingOnly: false },
    );
    expect(tasks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: ScheduledTaskKind.Custom,
        cronExpression: '0 3 * * *',
        nextRunAt: expect.any(Date),
      }),
    );
    expect(cronRegistry.registerTask).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'task-1' }),
      expect.any(Function),
    );
  });

  it('rejects invalid cron expressions', async () => {
    const { service } = createService();

    await expect(
      service.create({
        name: 'Broken cleanup',
        cronExpression: 'not cron',
        actionType: ScheduledTaskActionType.PruneAll,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('does not delete predefined tasks', async () => {
    const existing = task({
      kind: ScheduledTaskKind.Predefined,
      predefinedKey: 'prune-docker-images',
    });
    const { service } = createService({
      repository: {
        findById: jest.fn(async () => existing),
      },
    });

    await expect(service.remove(existing.id)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('keeps the timer registered when deleting a task fails', async () => {
    const existing = task({ kind: ScheduledTaskKind.Custom });
    const { service, cronRegistry } = createService({
      repository: {
        findById: jest.fn().mockResolvedValue(existing),
        remove: jest.fn().mockRejectedValue(new Error('database offline')),
      },
    });

    await expect(service.remove(existing.id)).rejects.toThrow(
      'database offline',
    );
    expect(cronRegistry.unregisterTask).not.toHaveBeenCalled();
  });

  it('changes retention without rewriting or re-registering the schedule', async () => {
    const existing = task({
      actionType: ScheduledTaskActionType.CleanWorkflowHistory,
      payloadJson: '{"retentionDays":7}',
    });
    const rescheduled = task({
      ...existing,
      cronExpression: '15 4 * * *',
      enabled: false,
      payloadJson: '{"retentionDays":14}',
    });
    const { service, tasks, cronRegistry } = createService({
      repository: {
        findById: jest
          .fn()
          .mockResolvedValueOnce(existing)
          .mockResolvedValueOnce(rescheduled),
        updatePayload: jest.fn().mockResolvedValue({ affected: 1 }),
        updateConfiguration: jest.fn(),
      },
    });

    await expect(
      service.update(existing.id, { payload: { retentionDays: 14 } }),
    ).resolves.toMatchObject({
      cronExpression: rescheduled.cronExpression,
      enabled: false,
      payload: { retentionDays: 14 },
    });
    expect(tasks.updatePayload).toHaveBeenCalledWith(
      existing.id,
      existing.actionType,
      '{"retentionDays":14}',
    );
    expect(tasks.updateConfiguration).not.toHaveBeenCalled();
    expect(cronRegistry.registerTask).not.toHaveBeenCalled();
  });

  it('runs the tasks that fill the memory a minute after a start', async () => {
    jest.useFakeTimers();
    try {
      const { service, taskRunner } = createService({
        repository: {
          findAll: jest.fn(async () => [
            task(),
            task({ id: 'task-2', actionType: 'check_image_updates' }),
          ]),
        },
        actions: { runsAfterStart: (type) => type === 'check_image_updates' },
      });
      service.onApplicationBootstrap();
      await jest.advanceTimersByTimeAsync(59_000);
      expect(taskRunner.runTask).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1_000);
      expect(jest.mocked(taskRunner.runTask).mock.calls).toEqual([
        ['task-2', expect.objectContaining({ cronExpression: '0 3 * * *' })],
      ]);
      service.onModuleDestroy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('runs them again when the setup is finished after that minute, and not before it', async () => {
    jest.useFakeTimers();
    try {
      let finishSetup = () => {};
      const { service, taskRunner } = createService({
        repository: { findAll: jest.fn(async () => [task()]) },
        actions: {
          runsAfterStart: () => true,
          onSetupDone: (listener) => {
            finishSetup = listener;
            return () => true;
          },
        },
      });
      service.onApplicationBootstrap();
      finishSetup();
      await jest.advanceTimersByTimeAsync(0);
      expect(taskRunner.runTask).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(60_000);
      expect(taskRunner.runTask).toHaveBeenCalledTimes(1);
      finishSetup();
      await jest.advanceTimersByTimeAsync(0);
      expect(taskRunner.runTask).toHaveBeenCalledTimes(2);
      service.onModuleDestroy();
    } finally {
      jest.useRealTimers();
    }
  });
});

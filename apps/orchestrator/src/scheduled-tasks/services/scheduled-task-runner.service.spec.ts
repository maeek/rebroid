import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { genericFailureMessage } from '../../common/errors/public-failure-message';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import {
  ScheduledTask,
  ScheduledTaskActionType,
  ScheduledTaskKind,
  ScheduledTaskLastStatus,
} from '../entities/scheduled-task.entity';
import { ScheduledTasksRepository } from '../persistence/scheduled-tasks.repository';
import { ScheduledTaskActionsService } from './scheduled-task-actions.service';
import { ScheduledTaskCronRegistryService } from './scheduled-task-cron-registry.service';
import { ScheduledTaskRunnerService } from './scheduled-task-runner.service';
import { ScheduledTasksService } from './scheduled-tasks.service';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('scheduled task execution reservation', () => {
  let database: SerializedSqliteDataSource;
  let tasks: ScheduledTasksRepository;
  let runner: ScheduledTaskRunnerService;
  const run = vi.fn();
  const unregisterTask = vi.fn();
  let held = false;

  beforeEach(async () => {
    held = false;
    database = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [ScheduledTask],
      synchronize: true,
    }).initialize();
    tasks = new ScheduledTasksRepository(database.getRepository(ScheduledTask));
    runner = new ScheduledTaskRunnerService(
      tasks,
      {
        run,
        isHeldBySetup: () => held,
      } as unknown as ScheduledTaskActionsService,
      { unregisterTask } as unknown as ScheduledTaskCronRegistryService,
    );
    run.mockReset().mockResolvedValue(undefined);
    unregisterTask.mockReset();
    await tasks.save(
      tasks.create({
        id: 'task-1',
        name: 'Cleanup',
        kind: ScheduledTaskKind.Custom,
        enabled: true,
        cronExpression: '0 3 * * *',
        actionType: ScheduledTaskActionType.CleanOrphanedApkFiles,
        payloadJson: null,
      }),
    );
  });

  afterEach(async () => {
    await database.destroy();
  });

  it.each(['[]', 'false', '{', ''])(
    'keeps an invalid stored payload visible and refuses to execute it (%s)',
    async (payloadJson) => {
      await tasks.updatePayload(
        'task-1',
        ScheduledTaskActionType.CleanOrphanedApkFiles,
        payloadJson,
      );
      const service = new ScheduledTasksService(
        tasks,
        { isListed: () => true } as never,
        {} as never,
        {} as never,
        runner,
      );
      await expect(service.runNow('task-1')).resolves.toMatchObject({
        id: 'task-1',
        payload: null,
        lastStatus: ScheduledTaskLastStatus.Failed,
        lastError: 'Stored maintenance task payload is invalid.',
      });
      await expect(service.list()).resolves.toHaveLength(1);
      expect(run).not.toHaveBeenCalled();
    },
  );

  it('leaves out a scheduled run that waits for the setup, but not Run now', async () => {
    held = true;
    const tick = { cronExpression: '0 3 * * *', isCurrent: () => true };
    await runner.runTask('task-1', tick);
    expect(run).not.toHaveBeenCalled();
    await expect(tasks.findById('task-1')).resolves.toMatchObject({
      lastStatus: ScheduledTaskLastStatus.NeverRun,
    });
    await runner.runTask('task-1');
    expect(run).toHaveBeenCalledTimes(1);
    held = false;
    await runner.runTask('task-1', tick);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('rejects a stale authorized action at update, run and removal', async () => {
    const service = new ScheduledTasksService(
      tasks,
      {} as never,
      {} as never,
      {} as never,
      runner,
    );
    const previous = ScheduledTaskActionType.CleanWorkflowHistory;
    await expect(service.runNow('task-1', previous)).rejects.toThrow(
      'scheduled task action changed',
    );
    await expect(
      service.update('task-1', { enabled: false }, previous),
    ).rejects.toThrow('scheduled task action changed');
    await expect(service.remove('task-1', previous)).rejects.toThrow(
      'scheduled task action changed',
    );
    await expect(
      tasks.deleteMatchingAction('task-1', previous),
    ).resolves.toMatchObject({ affected: 0 });
    await expect(service.get('task-1')).resolves.toMatchObject({
      enabled: true,
      actionType: ScheduledTaskActionType.CleanOrphanedApkFiles,
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('retains a concurrent cron edit when updating a task name', async () => {
    const registerTask = vi.fn();
    const service = new ScheduledTasksService(
      tasks,
      {} as never,
      { registerTask } as unknown as ScheduledTaskCronRegistryService,
      {} as never,
      runner,
    );
    await Promise.all([
      service.update('task-1', { cronExpression: '0 14 1 * 2' }),
      service.update('task-1', { name: 'Renamed' }),
    ]);

    await expect(service.get('task-1')).resolves.toMatchObject({
      name: 'Renamed',
      cronExpression: '0 14 1 * 2',
    });
    expect(registerTask).toHaveBeenLastCalledWith(
      expect.objectContaining({ cronExpression: '0 14 1 * 2' }),
      expect.any(Function),
    );
  });

  it('registers the committed schedule without a separate lookup', async () => {
    const registerTask = vi.fn();
    const service = new ScheduledTasksService(
      tasks,
      {} as never,
      { registerTask } as unknown as ScheduledTaskCronRegistryService,
      {} as never,
      runner,
    );
    vi.spyOn(tasks, 'findById').mockRejectedValueOnce(
      new Error('lookup failed'),
    );

    const update = { cronExpression: '0 4 * * *' };
    await expect(service.update('task-1', update)).resolves.toMatchObject(
      update,
    );
    expect(tasks.findById).not.toHaveBeenCalled();
    expect(registerTask).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'task-1', ...update }),
      expect.any(Function),
    );
  });

  it('keeps a pending cron tick when renaming the task', async () => {
    const scheduler = new SchedulerRegistry();
    const cronRegistry = new ScheduledTaskCronRegistryService(scheduler);
    const service = new ScheduledTasksService(
      tasks,
      {} as never,
      cronRegistry,
      { ensurePredefinedTasks: async () => undefined } as never,
      runner,
    );
    const name = 'scheduled-task:task-1';
    const lookup = deferred();
    const original = await tasks.findById('task-1');
    vi.spyOn(tasks, 'findById').mockImplementationOnce(async () => {
      await lookup.promise;
      return original;
    });
    const runTask = vi.spyOn(runner, 'runTask');

    try {
      await service.onModuleInit();
      const job = scheduler.getCronJob(name);
      await job.fireOnTick();
      expect(runTask).toHaveBeenCalledTimes(1);
      await service.update('task-1', { name: 'Renamed' });
      expect(scheduler.getCronJob(name)).toBe(job);
      lookup.resolve();
      await runTask.mock.results[0].value;
      expect(run).toHaveBeenCalledTimes(1);

      scheduler.deleteCronJob(name);
      await service.update('task-1', { name: 'Renamed again' });
      expect(scheduler.getCronJob(name).isActive).toBe(true);
    } finally {
      lookup.resolve();
      await runTask.mock.results[0]?.value;
      cronRegistry.unregisterTask('task-1');
    }
  });

  it('admits only one simultaneous cron or manual invocation', async () => {
    const completion = deferred();
    run.mockReturnValue(completion.promise);
    const first = runner.runTask('task-1');
    const second = runner.runTask('task-1', {
      cronExpression: '0 3 * * *',
      isCurrent: () => true,
    });
    await expect(runner.runTask('task-1')).rejects.toMatchObject({
      status: 409,
    });
    completion.resolve();
    await Promise.all([first, second]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('retains edits made during execution and schedules from current settings', async () => {
    run.mockImplementation(async () => {
      await tasks.updateConfiguration('task-1', () => ({
        name: 'Updated',
        enabled: false,
        nextRunAt: null,
        cronExpression: '0 4 * * *',
      }));
    });
    await runner.runTask('task-1');
    expect(await tasks.findById('task-1')).toMatchObject({
      name: 'Updated',
      enabled: false,
      cronExpression: '0 4 * * *',
      nextRunAt: null,
      lastStatus: ScheduledTaskLastStatus.Success,
    });
  });

  it('does not recreate a task removed during execution', async () => {
    run.mockImplementation(async () => {
      await tasks.remove((await tasks.findById('task-1'))!);
    });
    await runner.runTask('task-1');
    expect(await tasks.findById('task-1')).toBeNull();
  });

  it('stores a generic error for an upstream failure and keeps its own messages', async () => {
    run.mockRejectedValueOnce(
      Object.assign(new Error('(HTTP code 500) server error - socket /x'), {
        statusCode: 500,
        json: { message: 'socket /x' },
      }),
    );
    await runner.runTask('task-1');
    expect(await tasks.findById('task-1')).toMatchObject({
      lastStatus: ScheduledTaskLastStatus.Failed,
      lastError: genericFailureMessage,
    });

    run.mockRejectedValueOnce(
      new BadRequestException('danglingOnly must be a boolean.'),
    );
    await runner.runTask('task-1');
    expect(await tasks.findById('task-1')).toMatchObject({
      lastStatus: ScheduledTaskLastStatus.Failed,
      lastError: 'danglingOnly must be a boolean.',
    });
  });

  it('releases the reservation after completion persistence fails', async () => {
    vi.spyOn(tasks, 'recordRunResult').mockRejectedValueOnce(
      new Error('disk full'),
    );
    await expect(runner.runTask('task-1')).rejects.toThrow('disk full');
    await runner.runTask('task-1');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('keeps a newer schedule when a stale next-run write arrives', async () => {
    const original = (await tasks.findById('task-1'))!;
    const nextRunAt = new Date('2030-01-01T00:00:00Z');
    await tasks.updateConfiguration(original.id, () => ({
      enabled: false,
      nextRunAt: null,
    }));
    await tasks.updateNextRun(original, nextRunAt);
    expect(await tasks.findById('task-1')).toMatchObject({
      enabled: false,
      nextRunAt: null,
    });
  });

  it('skips a queued cron callback after disabling but still allows Run now', async () => {
    const task = (await tasks.findById('task-1'))!;
    await tasks.updateConfiguration(task.id, () => ({
      enabled: false,
      nextRunAt: null,
    }));
    await runner.runTask(task.id, {
      cronExpression: task.cronExpression,
      isCurrent: () => true,
    });
    expect(run).not.toHaveBeenCalled();
    await runner.runTask(task.id);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('ignores a tick from the previous enabled schedule after rescheduling', async () => {
    const original = (await tasks.findById('task-1'))!;
    await tasks.updateConfiguration(original.id, () => ({
      cronExpression: '0 4 * * *',
    }));
    await runner.runTask(original.id, {
      cronExpression: original.cronExpression,
      isCurrent: () => true,
    });
    expect(run).not.toHaveBeenCalled();
    await runner.runTask(original.id, {
      cronExpression: '0 4 * * *',
      isCurrent: () => true,
    });
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('a task of a feature-gated action', () => {
  let database: SerializedSqliteDataSource;
  let tasks: ScheduledTasksRepository;
  let service: ScheduledTasksService;
  let runner: ScheduledTaskRunnerService;
  let enabled: boolean;
  const gatedRun = vi.fn();
  const tick = { cronExpression: '0 3 * * *', isCurrent: () => true };

  beforeEach(async () => {
    enabled = false;
    gatedRun.mockReset().mockResolvedValue(undefined);
    database = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [ScheduledTask],
      synchronize: true,
    }).initialize();
    tasks = new ScheduledTasksRepository(database.getRepository(ScheduledTask));
    const actions = new ScheduledTaskActionsService(
      {
        isEnabled: () => enabled,
        assertEnabled: () => {
          if (!enabled) throw new FeatureDisabledException('feature.ocr');
        },
      } as unknown as FeatureFlagsService,
      jobLogRecorder().log,
    );
    actions.register({
      type: 'gated',
      label: 'Gated',
      description: 'A gated action.',
      capability: 'feature.ocr',
      featureFlag: 'feature.ocr',
      run: gatedRun,
    });
    runner = new ScheduledTaskRunnerService(tasks, actions, {
      unregisterTask: vi.fn(),
    } as unknown as ScheduledTaskCronRegistryService);
    service = new ScheduledTasksService(
      tasks,
      actions,
      {} as never,
      {} as never,
      runner,
    );
    for (const id of ['gated-task', 'plain-task']) {
      await tasks.save(
        tasks.create({
          id,
          name: id,
          kind: ScheduledTaskKind.Custom,
          enabled: true,
          cronExpression: '0 3 * * *',
          actionType:
            id === 'gated-task'
              ? 'gated'
              : ScheduledTaskActionType.CleanOrphanedApkFiles,
          payloadJson: null,
        }),
      );
    }
  });

  afterEach(async () => {
    await database.destroy();
  });

  it('is hidden from the task list while the flag is off', async () => {
    await expect(
      service.list().then((list) => list.map(({ id }) => id)),
    ).resolves.toEqual(['plain-task']);
    enabled = true;
    await expect(
      service.list().then((list) => list.map(({ id }) => id).sort()),
    ).resolves.toEqual(['gated-task', 'plain-task']);
  });

  it('skips a cron run silently: nothing runs and no status is recorded', async () => {
    await runner.runTask('gated-task', tick);
    expect(gatedRun).not.toHaveBeenCalled();
    await expect(tasks.findById('gated-task')).resolves.toMatchObject({
      lastStatus: ScheduledTaskLastStatus.NeverRun,
      lastError: null,
      lastRunAt: null,
    });
    enabled = true;
    await runner.runTask('gated-task', tick);
    expect(gatedRun).toHaveBeenCalledTimes(1);
  });

  it('fails Run now as feature disabled without running the action', async () => {
    await expect(service.runNow('gated-task')).rejects.toBeInstanceOf(
      FeatureDisabledException,
    );
    expect(gatedRun).not.toHaveBeenCalled();
    await expect(tasks.findById('gated-task')).resolves.toMatchObject({
      lastStatus: ScheduledTaskLastStatus.NeverRun,
    });
  });

  it('still records an action failure that is not about the flag', async () => {
    enabled = true;
    gatedRun.mockRejectedValue(new FeatureDisabledException('feature.ocr'));
    await runner.runTask('gated-task', tick);
    await expect(tasks.findById('gated-task')).resolves.toMatchObject({
      lastStatus: ScheduledTaskLastStatus.Failed,
    });
  });
});

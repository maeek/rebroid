import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { serveControllers } from '../feature-flags/testing/serve-controllers';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { withRetention } from './contracts/scheduled-task-retention-payload';
import type { ScheduledTask } from './entities/scheduled-task.entity';
import { ScheduledTasksRepository } from './persistence/scheduled-tasks.repository';
import { ScheduledTaskActionsService } from './services/scheduled-task-actions.service';
import { ScheduledTaskCronRegistryService } from './services/scheduled-task-cron-registry.service';
import { ScheduledTaskPredefinedSeederService } from './services/scheduled-task-predefined-seeder.service';
import { ScheduledTaskRunnerService } from './services/scheduled-task-runner.service';
import { ScheduledTasksService } from './services/scheduled-tasks.service';
import { ScheduledTasksController } from './controllers/scheduled-tasks.controller';
import { JOB_LOG } from '../job-log/contracts/job-log.port';
import { jobLogRecorder } from '../job-log/testing/job-log-recorder';

const request = {
  name: 'Log retention',
  cronExpression: '0 3 * * *',
  actionType: 'clean_runtime_logs',
};

describe('ScheduledTasksController', () => {
  let server: NestFastifyApplication;
  const tasks = {
    findAll: vi.fn(async () => []),
    create: vi.fn((values: Partial<ScheduledTask>) => values),
    save: vi.fn(async (task: Partial<ScheduledTask>) => ({
      ...task,
      id: 'task-1',
      createdAt: new Date('2026-12-13T10:00:00.000Z'),
      updatedAt: new Date('2026-12-13T10:00:00.000Z'),
    })),
    updateConfiguration: vi.fn(),
    updatePayload: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    server = await serveControllers({
      controllers: [ScheduledTasksController],
      providers: [
        ScheduledTasksService,
        ScheduledTaskActionsService,
        { provide: JOB_LOG, useValue: jobLogRecorder().log },
        {
          provide: FeatureFlagsService,
          useValue: { onUsageSetupDone: () => () => true },
        },
        { provide: ScheduledTasksRepository, useValue: tasks },
        {
          provide: ScheduledTaskCronRegistryService,
          useValue: { registerTask: vi.fn() },
        },
        {
          provide: ScheduledTaskPredefinedSeederService,
          useValue: { ensurePredefinedTasks: vi.fn() },
        },
        { provide: ScheduledTaskRunnerService, useValue: {} },
      ],
      beforeInit: (server) => {
        server.get(ScheduledTaskActionsService).register({
          type: 'clean_runtime_logs',
          label: 'Clean runtime logs',
          description: 'Remove old logs.',
          capability: 'feature.android',
          ...withRetention(30, vi.fn()),
        });
      },
    });
  });

  afterEach(() => server.close());

  const create = (payload: object) =>
    server.inject({ method: 'POST', url: '/scheduled-tasks', payload });

  it.each([
    [undefined, { retentionDays: 30 }],
    [null, { retentionDays: 30 }],
    [{ retentionDays: 3650 }, { retentionDays: 3650 }],
  ])('creates a task from the payload %j', async (payload, stored) => {
    const response = await create({ ...request, payload });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ ...request, payload: stored });
  });

  it.each([
    { retentionDays: 0 },
    { retentionDays: 3651 },
    { retentionDays: '14' },
    { keepLast: 3 },
  ])('refuses the payload %j before the action sees it', async (payload) => {
    const responses = [
      await create({ ...request, payload }),
      await server.inject({
        method: 'PATCH',
        url: '/scheduled-tasks/task-1',
        payload: { payload },
      }),
    ];
    for (const response of responses) {
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ fields: ['payload'] });
    }
    for (const write of [
      tasks.save,
      tasks.updateConfiguration,
      tasks.updatePayload,
    ])
      expect(write).not.toHaveBeenCalled();
  });

  it('leaves an action type that nobody registered to the service', async () => {
    const response = await create({ ...request, actionType: 'polish_disks' });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      message: 'Unsupported scheduled task action: polish_disks',
    });
    expect(tasks.save).not.toHaveBeenCalled();
  });

  it('previews a cron expression and refuses one of the wrong length', async () => {
    const preview = (cronExpression: string) =>
      server.inject({
        method: 'GET',
        url: '/scheduled-tasks/preview',
        query: { cronExpression },
      });

    const accepted = await preview('0 3 * * *');
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json()).toEqual({
      timeZone: expect.any(String),
      nextRunAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/),
    });

    const refused = await preview('* *');
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ fields: ['cronExpression'] });
  });
});

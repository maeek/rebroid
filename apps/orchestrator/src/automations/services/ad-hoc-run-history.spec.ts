import { Test } from '@nestjs/testing';
import { SerialQueue } from '../../common/serial-queue';
import { DataSource } from 'typeorm';
import { InitializeSqliteSchema1800000009000 } from '../../database/migrations/1800000009000-initialize-sqlite-schema';
import {
  AutomationRun,
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AdHocAiAutomationsService } from './ad-hoc-ai-automations.service';

it('pages and clears the selected attachment across interleaved conversation histories', async () => {
  const db = await new DataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [AutomationRun, AutomationRunEvent],
    migrations: [InitializeSqliteSchema1800000009000],
    migrationsRun: true,
  }).initialize();
  try {
    const table = db.getRepository(AutomationRun);
    const listConversationEvents = jest.fn().mockResolvedValue([]);
    const cancel = jest.fn(async (_owner: string, id: string) => {
      await table.update(id, { status: AutomationRunStatus.Canceled });
    });
    const module = await Test.createTestingModule({
      providers: [
        AdHocAiAutomationsService,
        AutomationsDtoMapper,
        {
          provide: AutomationRunsRepository,
          useValue: new AutomationRunsRepository(table, new SerialQueue()),
        },
        {
          provide: AutomationRunEventBus,
          useValue: { listConversationEvents },
        },
        { provide: AutomationRunnerService, useValue: { cancel } },
        {
          provide: AutomationTargetApplicationService,
          useValue: {
            assertOwnerAccess: () => ({
              kind: 'external',
              attachmentId: 'current',
            }),
          },
        },
      ],
    })
      .useMocker(() => ({}))
      .compile();
    const service = module.get(AdHocAiAutomationsService);
    const rows = [];
    for (const ownerUserId of ['owner', 'other']) {
      for (const targetDeviceId of ['phone', 'other-phone']) {
        for (const automationId of ['ephemeral-ai-task', 'workflow']) {
          for (let round = 0; round < 3; round++) {
            for (const targetAttachmentId of ['current', 'previous', null]) {
              const id: string = String(rows.length);
              rows.push({
                id,
                ownerUserId,
                targetDeviceId,
                automationId,
                targetAttachmentId,
                targetKind: 'external' as const,
                trigger: AutomationRunTrigger.Manual,
                status:
                  id === '0'
                    ? AutomationRunStatus.Running
                    : AutomationRunStatus.Success,
                createdAt: new Date('2026-01-01T00:00:00Z'),
              });
            }
          }
        }
      }
    }
    await table.insert(rows);
    const matches = rows.filter(
      (row) =>
        row.ownerUserId === 'owner' &&
        row.targetDeviceId === 'phone' &&
        row.automationId === 'ephemeral-ai-task' &&
        row.targetAttachmentId === 'current',
    );
    const newest = matches.map((row) => row.id).reverse();
    for (const limit of [1, 2, 3, 50]) {
      const history = await service.listAdHocAiRunHistory(
        'owner',
        'phone',
        limit,
        'current',
      );
      expect(history.map((item) => item.run.id)).toEqual(
        newest.slice(0, limit),
      );
      expect(listConversationEvents).toHaveBeenLastCalledWith(
        'owner',
        newest.slice(0, limit),
      );
    }
    await expect(
      service.clearAdHocAiRuns('owner', 'phone', 'previous'),
    ).rejects.toThrow('current device attachment');
    await expect(
      service.clearAdHocAiRuns('owner', 'phone', 'current'),
    ).resolves.toEqual({ cleared: matches.length });
    expect(cancel.mock.calls).toEqual([['owner', '0']]);
    expect(
      (await table.find({ select: { id: true } })).map((row) => row.id).sort(),
    ).toEqual(
      rows
        .map((row) => row.id)
        .filter((id) => !newest.includes(id))
        .sort(),
    );
    await expect(
      service.clearAdHocAiRuns('owner', 'phone', 'current'),
    ).resolves.toEqual({ cleared: 0 });
    await module.close();
  } finally {
    await db.destroy();
  }
});

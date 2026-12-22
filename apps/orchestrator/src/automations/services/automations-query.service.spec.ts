import { storedDefinitionJson } from '../testing/stored-definition-json';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { SerialQueue } from '../../common/serial-queue';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { orchestratorMigrations } from '../../database/migrations';
import type { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import {
  Automation,
  AutomationLastStatus,
} from '../entities/automation.entity';
import {
  AutomationRun,
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import {
  AutomationTrigger,
  AutomationTriggerType,
} from '../entities/automation-trigger.entity';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationTriggersRepository } from '../persistence/automation-triggers.repository';
import { AutomationsRepository } from '../persistence/automations.repository';
import { AutomationTriggersService } from './automation-triggers.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';

/** `debug.log` runs on every kind and `machine.start` on a virtual machine. */
const commands = {
  needsOf: (uses: string) =>
    ({ 'debug.log': [], 'machine.start': ['start'] })[uses] ?? ['android'],
} as unknown as AutomationCommandRegistryService;
const everyKind = ['device', 'virtual-machine'];

describe('workflow run summaries', () => {
  let db: SerializedSqliteDataSource;
  let definitions: AutomationDefinitionService;
  let queries: AutomationsQueryService;
  let runs: AutomationRunsRepository;

  beforeEach(async () => {
    db = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [Automation, AutomationRun, AutomationTrigger],
      migrations: orchestratorMigrations,
      migrationsRun: true,
    }).initialize();
    runs = new AutomationRunsRepository(
      db.getRepository(AutomationRun),
      new SerialQueue(),
    );
    definitions = new AutomationDefinitionService({} as never);
    queries = new AutomationsQueryService(
      new AutomationsRepository(db.getRepository(Automation)),
      runs,
      new AutomationsDtoMapper(definitions, commands),
    );
    await db.getRepository(Automation).insert({
      id: 'workflow',
      ownerUserId: 'owner',
      name: 'Check inventory',
      definitionJson: storedDefinitionJson({ metadata: {} }),
    });
  });

  afterEach(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  it('reads the input revision and declarations from the same runnable option row', async () => {
    const inputs = [{ key: 'pin', type: 'secret' }];
    await db.getRepository(Automation).update(
      { id: 'workflow' },
      {
        definitionJson: storedDefinitionJson({
          metadata: {},
          spec: { steps: [], inputs },
        }),
        inputRevision: 7,
      },
    );
    await expect(queries.listRunnableOptions('owner')).resolves.toEqual([
      {
        id: 'workflow',
        name: 'Check inventory',
        runsOn: everyKind,
        inputs,
        inputRevision: 7,
        configuredSecrets: [],
      },
    ]);
  });

  it('lists text and secret inputs without the machine', async () => {
    const machine = { key: 'machine', type: 'android', required: true };
    const save = (inputs: object[]) =>
      db.getRepository(Automation).update(
        { id: 'workflow' },
        {
          definitionJson: storedDefinitionJson({
            metadata: {},
            spec: { inputs },
          }),
        },
      );
    await save([machine]);
    for (const row of [
      ...(await queries.listOptions('owner')),
      ...(await queries.listRunnableOptions('owner')),
      await queries.get('owner', 'workflow'),
    ]) {
      expect(row).not.toHaveProperty('inputs');
      expect(row).not.toHaveProperty('configuredSecrets');
    }

    const title = { key: 'title', type: 'text' };
    await save([machine, title]);
    for (const [row] of [
      await queries.listOptions('owner'),
      await queries.listRunnableOptions('owner'),
    ])
      expect(row).toMatchObject({ inputs: [title], configuredSecrets: [] });
  });

  it('says which kinds of machine can run every step, wherever a workflow is offered', async () => {
    const save = (id: string, uses: string[]) =>
      db.getRepository(Automation).insert({
        id,
        ownerUserId: 'kinds',
        name: id,
        definitionJson: storedDefinitionJson({
          metadata: {},
          spec: {
            steps: uses.map((use) => ({ id: use, uses: use, with: {} })),
          },
        }),
      });
    await save('start', ['machine.start', 'debug.log']);
    await save('tap', ['android.tap']);
    await save('both', ['machine.start', 'android.tap']);

    const expected = {
      start: ['virtual-machine'],
      tap: ['device'],
      both: [],
    };
    const kinds = (rows: { id: string; runsOn: string[] }[]) =>
      Object.fromEntries(rows.map(({ id, runsOn }) => [id, runsOn]));
    expect(kinds(await queries.listOptions('kinds'))).toEqual(expected);
    expect(kinds(await queries.listRunnableOptions('kinds'))).toEqual(expected);
    expect((await queries.get('kinds', 'start')).runsOn).toEqual([
      'virtual-machine',
    ]);
  });

  it('uses a bounded database page and keeps search, totals and owner facets consistent', async () => {
    const repository = db.getRepository(Automation);
    await repository.insert([
      {
        id: 'b',
        ownerUserId: 'owner',
        name: 'Łódź inventory',
        definitionJson: storedDefinitionJson({
          metadata: { tags: [{ name: 'nightly', color: '#64748b' }] },
        }),
      },
      {
        id: 'a',
        ownerUserId: 'owner',
        name: 'ŁÓDŹ inventory',
        definitionJson: storedDefinitionJson({ metadata: {} }),
      },
      {
        id: 'c',
        ownerUserId: 'another-owner',
        name: 'Łódź inventory',
        definitionJson: storedDefinitionJson({
          metadata: { tags: [{ name: 'private', color: '#64748b' }] },
        }),
      },
    ]);
    const queryLog = jest.spyOn(db.logger, 'logQuery');
    const result = await queries.listGrid({
      ownerUserId: 'owner',
      page: 2,
      pageSize: 1,
      q: 'łódź',
      sort: 'name:asc',
    });

    expect(result).toMatchObject({
      total: 2,
      items: [{ id: 'b' }],
      facets: { tags: ['nightly'], targetDeviceIds: [] },
    });
    expect(
      queryLog.mock.calls.some(([sql]) => sql.includes(' LIMIT 1 OFFSET 1')),
    ).toBe(true);
  });

  it('returns paged summaries with nested step counts and leaves YAML to full workflow reads', async () => {
    const log = (id: string) => ({
      id,
      uses: 'debug.log',
      with: { message: id },
    });
    const definition: AutomationDefinition = {
      apiVersion: 'rebroid.io/automation/v2',
      kind: 'AndroidAutomation',
      metadata: {
        name: 'Inventory audit',
        tags: [{ name: 'nightly', color: '#64748b' }],
      },
      spec: {
        steps: [
          {
            id: 'condition',
            type: 'condition',
            condition: {
              groups: [
                {
                  conditions: [
                    {
                      value: { source: 'literal', value: true },
                      operator: 'isTrue',
                    },
                  ],
                },
              ],
            },
            then: [log('then')],
            else: [log('else')],
          },
          {
            id: 'switch',
            type: 'switch',
            value: { source: 'literal', value: 'a' },
            cases: [{ value: 'a', steps: [log('case')] }],
            default: [log('default')],
          },
          {
            id: 'repeat',
            type: 'repeat',
            count: 3,
            maxIterations: 3,
            steps: [log('repeat-log')],
          },
        ],
      },
    };
    await db.getRepository(Automation).insert({
      id: 'audit',
      ownerUserId: 'owner',
      name: 'Inventory audit',
      definitionJson: storedDefinitionJson(definition),
    });
    const trigger = {
      ownerUserId: 'owner',
      automationId: 'audit',
      targetDeviceId: 'app-1',
      triggerType: AutomationTriggerType.Schedule,
      triggerConfigJson: '{}',
    };
    await db.getRepository(AutomationTrigger).insert([
      { ...trigger, name: 'Inventory morning' },
      { ...trigger, name: 'Inventory evening' },
    ]);
    const toYaml = jest.spyOn(definitions, 'toYaml');

    const grid = await queries.listGrid({
      ownerUserId: 'owner',
      q: 'inventory',
      sort: 'name:asc',
      page: 2,
      pageSize: 1,
    });
    expect(grid).toMatchObject({
      total: 2,
      page: 2,
      pageSize: 1,
      facets: { tags: ['nightly'], targetDeviceIds: ['app-1'] },
      items: [
        {
          id: 'audit',
          tags: [{ name: 'nightly' }],
          stepCount: 8,
          targetDeviceIds: ['app-1'],
        },
      ],
    });
    expect(grid.items[0]).not.toHaveProperty('definition');
    expect(grid.items[0]).not.toHaveProperty('yaml');
    expect(
      (await queries.listOptions('owner')).find(({ id }) => id === 'audit'),
    ).toEqual({
      id: 'audit',
      name: 'Inventory audit',
      description: null,
      runsOn: everyKind,
      inputRevision: 0,
      tags: definition.metadata.tags,
      topLevelStepCount: 3,
    });
    expect(
      (await queries.listRunnableOptions('owner')).find(
        ({ id }) => id === 'audit',
      ),
    ).toEqual({
      id: 'audit',
      name: 'Inventory audit',
      runsOn: everyKind,
      inputRevision: 0,
    });
    await expect(queries.listOptions('other-owner')).resolves.toEqual([]);
    await expect(queries.listRunnableOptions('other-owner')).resolves.toEqual(
      [],
    );
    expect(toYaml).not.toHaveBeenCalled();
    await expect(queries.get('owner', 'audit')).resolves.toMatchObject({
      definition,
      yaml: expect.stringContaining('name: Inventory audit'),
    });
  });

  it('shows a failed run before any steps start, even after an older run completes', async () => {
    await expect(queries.get('owner', 'workflow')).resolves.toMatchObject({
      lastRunId: null,
      lastRunAt: null,
      lastStatus: AutomationLastStatus.NeverRun,
      lastError: null,
    });

    const enqueue = (targetDeviceId: string) =>
      db.getRepository(AutomationRun).save({
        automationId: 'workflow',
        ownerUserId: 'owner',
        targetDeviceId,
        trigger: AutomationRunTrigger.Manual,
        status: AutomationRunStatus.Queued,
        createdAt: new Date('2026-01-02T00:00:00Z'),
      });
    const older = await enqueue('app-1');
    const newer = await enqueue('app-2');

    await db.getRepository(AutomationRun).update(newer.id, {
      status: AutomationRunStatus.Failed,
      error: 'Run authorization was revoked.',
      completedAt: new Date('2026-01-02T00:00:01Z'),
    });
    await db.getRepository(AutomationRun).update(older.id, {
      status: AutomationRunStatus.Canceled,
      error: 'Canceled by user.',
      completedAt: new Date('2026-01-02T00:00:02Z'),
    });

    const summary = {
      lastStatus: AutomationLastStatus.Failed,
      lastError: 'Run authorization was revoked.',
      lastRunAt: '2026-01-02T00:00:01.000Z',
    };
    await expect(
      runs.listHistoryForAutomation('owner', 'workflow'),
    ).resolves.toMatchObject([
      { run: { id: newer.id } },
      { run: { id: older.id } },
    ]);
    await expect(queries.get('owner', 'workflow')).resolves.toMatchObject(
      summary,
    );
    await expect(
      queries.listGrid({
        ownerUserId: 'owner',
        status: AutomationLastStatus.Failed,
      }),
    ).resolves.toMatchObject({ total: 1, items: [summary] });
  });

  it('shows scheduled rejection separately from recorded runs until a later run is queued', async () => {
    const triggers = new AutomationTriggersRepository(
      db.getRepository(AutomationTrigger),
    );
    const automations = new AutomationsRepository(db.getRepository(Automation));
    const listDefinitions = jest.spyOn(automations, 'listByOwner');
    const listNames = jest.spyOn(automations, 'listRunnableByOwner');
    const service = new AutomationTriggersService(
      automations,
      triggers,
      {} as never,
      new AutomationsDtoMapper(
        new AutomationDefinitionService({} as never),
        commands,
      ),
      {} as never,
      queries,
      {} as never,
      runs,
      {} as never,
    );
    const trigger = await triggers.save(
      triggers.create({
        ownerUserId: 'owner',
        name: 'Inventory schedule',
        automationId: 'workflow',
        targetDeviceId: 'app',
        triggerType: AutomationTriggerType.Schedule,
        triggerConfigJson: '{}',
      }),
    );
    await expect(
      service.listGrid({ ownerUserId: 'owner', q: '  ' }),
    ).resolves.toMatchObject({ total: 1 });
    expect(listNames).not.toHaveBeenCalled();
    await expect(
      service.listGrid({ ownerUserId: 'owner', q: 'Check inventory' }),
    ).resolves.toMatchObject({ total: 1 });
    expect(listNames).not.toHaveBeenCalled();
    expect(listDefinitions).not.toHaveBeenCalled();

    const enqueue = (createdAt: string) =>
      db.getRepository(AutomationRun).save({
        automationId: 'workflow',
        automationTriggerId: trigger.id,
        ownerUserId: 'owner',
        targetDeviceId: 'app',
        trigger: AutomationRunTrigger.Schedule,
        createdAt: new Date(createdAt),
      });
    await triggers.updateSchedule(trigger, new Date('2026-01-02T00:00:00Z'), {
      at: new Date('2026-01-01T00:00:00Z'),
      message: 'First enqueue rejected.',
    });
    await expect(service.get('owner', trigger.id)).resolves.toMatchObject({
      lastRunId: null,
      lastRunAt: null,
      lastStatus: AutomationLastStatus.Failed,
      lastError: 'First enqueue rejected.',
    });

    const oldRun = await enqueue('2026-01-02T00:00:00Z');
    await db.getRepository(AutomationRun).update(oldRun.id, {
      status: AutomationRunStatus.Success,
      completedAt: new Date('2026-01-02T00:00:01Z'),
    });
    await triggers.updateSchedule(trigger, new Date('2026-01-03T00:00:00Z'), {
      at: new Date('2026-01-02T00:00:02Z'),
      message: 'Target already reserved.',
    });
    const failed = {
      lastRunAt: '2026-01-02T00:00:01.000Z',
      lastStatus: AutomationLastStatus.Failed,
      lastError: 'Target already reserved.',
      nextRunAt: '2026-01-03T00:00:00.000Z',
    };
    await expect(service.get('owner', trigger.id)).resolves.toMatchObject(
      failed,
    );
    await expect(
      service.listGrid({
        ownerUserId: 'owner',
        status: AutomationLastStatus.Failed,
      }),
    ).resolves.toMatchObject({ total: 1, items: [failed] });

    await enqueue('2026-01-03T00:00:00Z');
    await expect(service.list('owner')).resolves.toMatchObject([
      {
        lastRunAt: '2026-01-03T00:00:00.000Z',
        lastStatus: AutomationLastStatus.Running,
        lastError: null,
      },
    ]);
  });
});

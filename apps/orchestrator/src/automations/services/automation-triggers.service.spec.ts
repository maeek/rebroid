import { storedDefinitionJson } from '../testing/stored-definition-json';
import { BadRequestException, ConflictException, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { genericFailureMessage } from '../../common/errors/public-failure-message';
import { setImmediate } from 'node:timers/promises';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { CreateAutomationTriggerDto } from '../dto/automation-trigger.dto';
import {
  AutomationStartPolicy,
  AutomationTrigger,
  AutomationTriggerType,
} from '../entities/automation-trigger.entity';
import { Automation } from '../entities/automation.entity';
import { AutomationRun } from '../entities/automation-run.entity';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationTriggersRepository } from '../persistence/automation-triggers.repository';
import { AutomationsRepository } from '../persistence/automations.repository';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import {
  WORKFLOW_TARGETS,
  type FoundTarget,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import { needsOf } from '../testing/command-registry';
import { androidWorkflowTargets } from '../../android-apps/testing/android-workflow-targets';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import { AutomationTriggerSchedulerService } from './automation-trigger-scheduler.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';
import { AutomationTriggersService } from './automation-triggers.service';

describe('trigger configuration', () => {
  let database: SerializedSqliteDataSource;
  let service: AutomationTriggersService;
  let repository: AutomationTriggersRepository;
  const assertOwnerAccess = jest.fn();
  const getEntity = jest.fn();
  const enqueue = jest.fn();
  const assertRunsOn = jest.fn();
  const unregister = jest.fn();
  const register = jest.fn();
  const findByOwnerAndId = jest.fn();
  const input: CreateAutomationTriggerDto = {
    ownerUserId: 'owner',
    name: 'Morning check',
    automationId: 'workflow',
    targetDeviceId: 'app',
    triggerType: AutomationTriggerType.Schedule,
    triggerConfig: { cronExpression: '0 9 * * *' },
    description: '  Stock check before opening.  ',
    tags: [{ name: 'nightly', color: '#2563eb' }],
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    getEntity.mockResolvedValue({
      id: input.automationId,
      definitionJson: storedDefinitionJson({ spec: { steps: [] } }),
    });
    database = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [AutomationTrigger, Automation, AutomationRun],
      synchronize: true,
    }).initialize();
    repository = new AutomationTriggersRepository(
      database.getRepository(AutomationTrigger),
    );
    const module = await Test.createTestingModule({
      providers: [
        AutomationTriggersService,
        AutomationsDtoMapper,
        {
          provide: AutomationTriggersRepository,
          useValue: repository,
        },
        {
          provide: AutomationsRepository,
          useValue: {
            listNamesByOwner: jest.fn().mockResolvedValue([]),
            findByOwnerAndId,
          },
        },
        {
          provide: AutomationRunnerService,
          useValue: {
            enqueue,
            assertRunsOn,
            validateBoundFields: jest.fn(),
            refusalOf: (device: FoundTarget, request: object) =>
              device.refusalOf?.({ ...request, needsOf } as never),
          },
        },
        {
          provide: AutomationRunsRepository,
          useValue: {
            latestForTriggers: jest.fn().mockResolvedValue(new Map()),
          },
        },
        { provide: AutomationDefinitionService, useValue: {} },
        {
          provide: AutomationTriggerSchedulerService,
          useValue: {
            normalizeConfig: jest.fn((_type, config) => config),
            nextRunForTrigger: jest.fn(() => new Date('2026-11-09T09:00:00Z')),
            parseScheduleConfig: (trigger: AutomationTrigger) =>
              JSON.parse(trigger.triggerConfigJson) as unknown,
            register,
            unregister,
          },
        },
        { provide: AutomationsQueryService, useValue: { getEntity } },
        {
          provide: AutomationTargetApplicationService,
          useValue: { assertOwnerAccess },
        },
        { provide: WORKFLOW_TARGETS, useValue: androidWorkflowTargets() },
      ],
    }).compile();
    service = module.get(AutomationTriggersService);
  });

  describe('of a workflow that no device can run', () => {
    beforeEach(() => {
      assertRunsOn.mockImplementation((kind: string) => {
        throw new BadRequestException(`This workflow cannot run on ${kind}.`);
      });
    });
    afterEach(() => assertRunsOn.mockReset());

    it('is not created', async () => {
      await expect(service.create(input)).rejects.toThrow(
        'cannot run on device',
      );
      expect(await repository.findAll()).toEqual([]);
    });

    it.each([{ automationId: 'other-workflow' }, { targetDeviceId: 'other' }])(
      'is not made by a change to %o, and stays possible to rename and turn off',
      async (change) => {
        assertRunsOn.mockImplementationOnce(() => undefined);
        const { id } = await service.create(input);

        await expect(service.update('owner', id, change)).rejects.toThrow(
          'cannot run on device',
        );
        // A form sends the workflow and the device along with every change.
        await expect(
          service.update('owner', id, {
            name: 'Renamed',
            enabled: false,
            automationId: input.automationId,
            targetDeviceId: input.targetDeviceId,
          }),
        ).resolves.toMatchObject({ name: 'Renamed', enabled: false });
      },
    );
  });

  it('can still be renamed and turned off on a connected phone after its workflow changed its type', async () => {
    const phone = await androidWorkflowTargets({
      get: async () => ({ kind: 'external', ownerUserId: 'owner' }),
    })
      .providerOf('device')
      .find?.({ kind: 'device', id: 'app' }, 'owner');
    assertOwnerAccess.mockResolvedValueOnce(phone).mockResolvedValueOnce(phone);
    const { id } = await service.create(input);
    getEntity.mockResolvedValue({
      id: input.automationId,
      definitionJson: storedDefinitionJson({
        spec: {
          inputs: [{ key: 'machine', type: 'virtual-machine', required: true }],
          steps: [{ id: 'start', uses: 'machine.start', with: {} }],
        },
      }),
    });
    await expect(
      service.update('owner', id, { name: 'Renamed', enabled: false }),
    ).resolves.toMatchObject({ name: 'Renamed', enabled: false });
  });

  it('schedules a workflow whose only input is its machine without a value for it', async () => {
    getEntity.mockResolvedValue({
      id: input.automationId,
      definitionJson: storedDefinitionJson({
        spec: { inputs: [{ key: 'machine', type: 'android', required: true }] },
      }),
    });
    enqueue.mockResolvedValueOnce({ id: 'run', createdAt: new Date() });
    const { id } = await service.create(input);
    await service.run('owner', id);
    expect(enqueue.mock.calls[0][2]).not.toHaveProperty('inputs');
  });

  it('refuses the machine of the workflow as an input', async () => {
    const message = '"machine" is the machine of the run.';
    await expect(
      service.create({
        ...input,
        triggerConfig: {
          cronExpression: '0 9 * * *',
          inputs: { machine: 'app' },
        },
      }),
    ).rejects.toThrow(message);
    await expect(
      service.create({ ...input, secretChanges: { machine: 'app' } }),
    ).rejects.toThrow(message);
  });

  it('passes the text input that a v2 workflow calls machine', async () => {
    getEntity.mockResolvedValue({
      id: input.automationId,
      definitionJson: JSON.stringify({
        apiVersion: 'rebroid.io/automation/v2',
        kind: 'AndroidAutomation',
        metadata: { name: 'Till' },
        spec: { inputs: [{ key: 'machine', type: 'text' }], steps: [] },
      }),
    });
    enqueue.mockResolvedValueOnce({ id: 'run', createdAt: new Date() });
    const { id } = await service.create({
      ...input,
      triggerConfig: {
        cronExpression: '0 9 * * *',
        inputs: { machine: 'front' },
      },
    });
    await service.run('owner', id);
    expect(enqueue.mock.calls[0][2]).toMatchObject({
      inputs: { machine: 'front' },
    });
  });

  it('returns the accepted run when next-run bookkeeping fails', async () => {
    const trigger = await service.create(input);
    enqueue.mockResolvedValueOnce({
      id: 'accepted-run',
      createdAt: new Date(),
      startedAt: null,
      completedAt: null,
    });
    jest
      .spyOn(repository, 'updateSchedule')
      .mockRejectedValueOnce(new Error('write failed'));

    await expect(service.run('owner', trigger.id)).resolves.toMatchObject({
      id: 'accepted-run',
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('keeps saved secrets write-only through reads, unrelated changes, stale writes and rotation', async () => {
    const originalKey = process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = '44'.repeat(32);
    try {
      const definitionJson = storedDefinitionJson({
        spec: { inputs: [{ key: 'marker', type: 'secret' }], steps: [] },
      });
      const workflow = {
        id: input.automationId,
        ownerUserId: 'owner',
        definitionJson,
      };
      getEntity.mockResolvedValue(workflow);
      const secret = '  simulated comparison value ';
      const trigger = await service.create({
        ...input,
        secretChanges: { marker: secret },
      });
      expect(trigger.configuredSecrets).toEqual(['marker']);
      const loaded = await repository.findByOwnerAndId('owner', trigger.id);
      expect(loaded?.inputSecretsJson).toBeTruthy();
      expect(loaded?.inputSecretsJson).not.toContain(secret);
      const renamed = await service.update('owner', trigger.id, {
        name: 'Renamed',
      });
      expect(
        (await repository.findByOwnerAndId('owner', trigger.id))
          ?.inputSecretsJson,
      ).toBe(loaded?.inputSecretsJson);
      expect(
        JSON.stringify([
          trigger,
          renamed,
          await service.list('owner'),
          await service.get('owner', trigger.id),
        ]),
      ).not.toContain(secret);
      await expect(
        service.update('owner', trigger.id, {
          inputRevision: trigger.inputRevision,
          secretChanges: { marker: 'replacement' },
        }),
      ).rejects.toThrow('Reload');
      enqueue.mockResolvedValueOnce({ id: 'run' });
      await service.run('owner', trigger.id);
      const options = enqueue.mock.calls[0][2] as {
        inputs: Record<string, string>;
        assertInputBindings: () => Promise<void>;
      };
      expect(options.inputs).toEqual({ marker: secret });
      await options.assertInputBindings();
      const cleared = await service.update('owner', trigger.id, {
        inputRevision: renamed.inputRevision,
        secretChanges: { marker: null },
      });
      expect(cleared.configuredSecrets).toEqual([]);
      await expect(options.assertInputBindings()).rejects.toThrow(
        'have changed',
      );
    } finally {
      if (originalKey === undefined)
        delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
      else process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = originalKey;
    }
  });

  it('preserves a rotated credential when another caller retargets a schedule without its current revision', async () => {
    const env = jest.replaceProperty(process, 'env', {
      ...process.env,
      WORKFLOW_INPUT_ENCRYPTION_KEYS: '55'.repeat(32),
    });
    try {
      const source = {
        id: input.automationId,
        ownerUserId: input.ownerUserId,
        definitionJson: storedDefinitionJson({
          spec: { inputs: [{ key: 'marker', type: 'secret' }], steps: [] },
        }),
      };
      getEntity.mockResolvedValue(source);
      const original = await service.create({
        ...input,
        secretChanges: { marker: 'first test value' },
      });
      const rotated = await service.update('owner', original.id, {
        inputRevision: original.inputRevision,
        secretChanges: { marker: 'second test value' },
      });
      const afterRotation = await repository.findByOwnerAndId(
        'owner',
        original.id,
      );
      const destination = { ...source, id: 'another-workflow' };
      getEntity.mockResolvedValue(destination);
      for (const inputRevision of [undefined, original.inputRevision]) {
        await expect(
          service.update('owner', original.id, {
            automationId: destination.id,
            inputRevision,
          }),
        ).rejects.toThrow('Reload');
      }
      await expect(
        repository.findByOwnerAndId('owner', original.id),
      ).resolves.toMatchObject({
        automationId: source.id,
        inputRevision: rotated.inputRevision,
        inputSecretsJson: afterRotation!.inputSecretsJson,
      });
      await expect(
        service.update('owner', original.id, {
          automationId: destination.id,
          inputRevision: rotated.inputRevision,
        }),
      ).resolves.toMatchObject({
        automationId: destination.id,
        configuredSecrets: [],
      });
      getEntity.mockResolvedValue(source);
      await expect(
        service.update('owner', original.id, { automationId: source.id }),
      ).resolves.toMatchObject({
        automationId: source.id,
        configuredSecrets: [],
      });
    } finally {
      env.restore();
    }
  });

  it('repairs obsolete managed-schedule secrets explicitly and preserves other credentials', async () => {
    const originalKey = process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = '44'.repeat(32);
    try {
      const setKeys = (keys: string[]) =>
        getEntity.mockResolvedValue({
          id: input.automationId,
          ownerUserId: 'owner',
          definitionJson: storedDefinitionJson({
            spec: {
              steps: [],
              inputs: keys.map((key) => ({ key, type: 'secret' })),
            },
          }),
        });
      setKeys(['retired', 'keep']);
      const trigger = await service.create({
        ...input,
        secretChanges: { retired: 'old-value', keep: 'kept-value' },
      });
      setKeys(['keep']);
      await expect(service.run('owner', trigger.id)).rejects.toThrow(
        'unavailable secret',
      );
      // Editing other bindings must not silently delete a saved credential.
      await expect(
        service.update('owner', trigger.id, {
          inputRevision: trigger.inputRevision,
          triggerConfig: { inputs: {} },
        }),
      ).rejects.toThrow('unavailable secret');
      const renamed = await service.update('owner', trigger.id, {
        name: 'Updated schedule',
      });
      await expect(
        service.update('owner', trigger.id, {
          inputRevision: trigger.inputRevision,
          secretChanges: { retired: null },
        }),
      ).rejects.toThrow('Reload');
      expect(renamed.configuredSecrets).toEqual(['retired', 'keep']);
      const repaired = await service.update('owner', trigger.id, {
        inputRevision: renamed.inputRevision,
        secretChanges: { retired: null },
      });
      expect(repaired.configuredSecrets).toEqual(['keep']);
      for (const inputRevision of [renamed.inputRevision, undefined]) {
        await expect(
          service.update('owner', trigger.id, {
            inputRevision,
            secretChanges: { retired: null },
          }),
        ).rejects.toMatchObject({ status: 409 });
      }
      enqueue.mockResolvedValueOnce({ id: 'run' });
      await service.run('owner', trigger.id);
      expect(enqueue.mock.calls[0][2]).toMatchObject({
        inputs: { keep: 'kept-value' },
      });
    } finally {
      if (originalKey === undefined)
        delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
      else process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = originalKey;
    }
  });

  it('keeps the timer registered when deletion fails', async () => {
    const trigger = await service.create(input);
    jest
      .spyOn(repository, 'remove')
      .mockRejectedValueOnce(new Error('delete failed'));
    await expect(service.remove('owner', trigger.id)).rejects.toThrow(
      'delete failed',
    );
    expect(unregister).not.toHaveBeenCalled();
  });

  it.each([
    [
      'an upstream failure body',
      { error: { message: 'Incorrect API key provided: sk-upstream' } },
      genericFailureMessage,
    ],
    [
      'its own conflict',
      new ConflictException(
        'Saved trigger inputs have changed. Start a new run.',
      ),
      'Saved trigger inputs have changed. Start a new run.',
    ],
  ])(
    'stores a public enqueue error for %s',
    async (_label, failure, lastError) => {
      findByOwnerAndId.mockResolvedValue({
        id: input.automationId,
        ownerUserId: input.ownerUserId,
        definitionJson: storedDefinitionJson({ spec: { steps: [] } }),
      });
      enqueue.mockRejectedValueOnce(failure);
      const warned = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      const recorded = new Promise<string | undefined>((resolve) => {
        jest
          .spyOn(repository, 'updateSchedule')
          .mockImplementationOnce(async (_trigger, _next, value) => {
            resolve(value?.message);
            return undefined as never;
          });
      });
      try {
        const trigger = await service.create(input);
        const tick = register.mock.calls[0][1] as (value: {
          cronExpression: string;
          isCurrent: () => boolean;
        }) => void;
        tick({ cronExpression: '0 9 * * *', isCurrent: () => true });

        await expect(recorded).resolves.toBe(lastError);
        expect(warned).toHaveBeenCalledWith(
          expect.stringContaining(`automation trigger ${trigger.id}`),
        );
      } finally {
        warned.mockRestore();
      }
    },
  );

  it.each([
    [
      'feature.android',
      'Skipped (feature_disabled): Android is turned off, so its devices cannot run workflows.',
    ],
    ['feature.ai', undefined],
  ] as const)(
    'skips a schedule while %s is off and says so only for the kind of its target',
    async (feature, message) => {
      findByOwnerAndId.mockResolvedValue({
        id: input.automationId,
        ownerUserId: input.ownerUserId,
        definitionJson: storedDefinitionJson({ spec: { steps: [] } }),
      });
      enqueue.mockRejectedValueOnce(new FeatureDisabledException(feature));
      const recorded = new Promise<string | undefined>((resolve) => {
        jest
          .spyOn(repository, 'updateSchedule')
          .mockImplementationOnce(async (_trigger, _next, value) => {
            resolve(value?.message);
            return undefined as never;
          });
      });
      await service.create(input);
      const tick = register.mock.calls[0][1] as (value: {
        cronExpression: string;
        isCurrent: () => boolean;
      }) => void;
      tick({ cronExpression: '0 9 * * *', isCurrent: () => true });

      await expect(recorded).resolves.toBe(message);
    },
  );

  it('does not enqueue from a superseded expression after a tick starts', async () => {
    const started = new Promise<void>((resolve) => {
      findByOwnerAndId.mockImplementationOnce(
        () =>
          new Promise((finish) => {
            resolve();
            completeLookup = () => finish({ id: input.automationId });
          }),
      );
    });
    let completeLookup!: () => void;
    const trigger = await service.create(input);
    const tick = register.mock.calls[0][1] as (value: {
      cronExpression: string;
      isCurrent: () => boolean;
    }) => void;
    tick({ cronExpression: '0 9 * * *', isCurrent: () => true });
    await started;
    try {
      await service.update(input.ownerUserId, trigger.id, {
        triggerConfig: { cronExpression: '0 11 * * *' },
      });
    } finally {
      completeLookup();
    }
    await setImmediate();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('merges concurrent cron and start-policy edits with other trigger changes', async () => {
    const created = await service.create({
      ...input,
      triggerConfig: {
        cronExpression: '0 8 1 * 1',
        startPolicy: AutomationStartPolicy.StartIfNeeded,
      },
    });
    await Promise.all([
      service.update('owner', created.id, {
        triggerConfig: { cronExpression: '0 14 1 * 2' },
      }),
      service.update('owner', created.id, {
        triggerConfig: { startPolicy: AutomationStartPolicy.RequireRunning },
      }),
      service.update('owner', created.id, { name: 'Renamed' }),
    ]);
    await expect(service.get('owner', created.id)).resolves.toMatchObject({
      name: 'Renamed',
      triggerConfig: {
        cronExpression: '0 14 1 * 2',
        startPolicy: AutomationStartPolicy.RequireRunning,
      },
    });
  });

  afterEach(async () => {
    if (database?.isInitialized) await database.destroy();
  });

  it('persists and returns descriptions, keeps omitted values, and clears explicit empty values', async () => {
    const created = await service.create(input);
    expect(created.description).toBe('Stock check before opening.');
    expect((await service.get('owner', created.id)).description).toBe(
      created.description,
    );
    expect(
      (await service.update('owner', created.id, { enabled: false }))
        .description,
    ).toBe(created.description);
    expect(
      (
        await service.update('owner', created.id, {
          description: '  New notes  ',
        })
      ).description,
    ).toBe('New notes');
    expect(
      (await service.update('owner', created.id, { description: '  ' }))
        .description,
    ).toBeNull();
    await service.update('owner', created.id, { description: 'Notes' });
    expect(
      (await service.update('owner', created.id, { description: null }))
        .description,
    ).toBeNull();
    expect(getEntity).toHaveBeenCalledWith('owner', 'workflow');
    expect(assertOwnerAccess).toHaveBeenCalledWith('owner', 'app');
  });

  it('searches descriptions within the owner scope and retains tag facets independently of search', async () => {
    const created = await service.create(input);
    await service.create({
      ...input,
      ownerUserId: 'other',
      name: 'Foreign trigger',
      tags: [{ name: 'private', color: '#64748b' }],
    });
    const page = await service.listGrid({
      ownerUserId: 'owner',
      q: 'before opening',
    });
    expect(page.items.map((item) => item.id)).toEqual([created.id]);
    const empty = await service.listGrid({
      ownerUserId: 'owner',
      q: 'no match',
    });
    expect(empty.total).toBe(0);
    expect(empty.facets.tags).toEqual(['nightly']);
    await expect(
      service.update('other', created.id, { description: 'Unauthorized' }),
    ).rejects.toThrow('was not found');
  });
});

import { ConflictException, NotFoundException } from '@nestjs/common';
import type { AutomationDefinitionStep } from '@rebroid/core/automation/definition';
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types';
import { SerialQueue } from '../../common/serial-queue';
import { orchestratorMigrations } from '../../database/migrations';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import { MetricsService } from '../../metrics/metrics.service';
import {
  type MachinePowerPort,
  type MachineStatePort,
  TargetOperationError,
} from '../../workflow-targets/contracts/machine-ports';
import type { VirtualMachineTarget } from '../../workflow-targets/contracts/workflow-targets.port';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import { Automation } from '../entities/automation.entity';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import {
  AutomationRun,
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { AutomationRunEventsRepository } from '../persistence/automation-run-events.repository';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunRequestsService } from '../services/automation-run-requests.service';
import { AutomationsDtoMapper } from '../services/automations-dto-mapper.service';
import { androidWorkflowTargets } from '../testing/android-workflow-targets';
import { commandRegistry } from '../testing/command-registry';
import { storedDefinitionJson } from '../testing/stored-definition-json';
import { AutomationRunExecutionService } from './automation-run-execution.service';
import { AutomationRunnerRecorderService } from './automation-runner-recorder.service';
import { AutomationRunnerService } from './automation-runner.service';
import type { AutomationStepResult } from './automation-runner.types';
import { AutomationStepExecutorService } from './automation-step-executor.service';

const machine = {
  kind: 'virtual-machine',
  hostId: 'host-a',
  uuid: 'a0000000-0000-4000-8000-000000000001',
} as const satisfies VirtualMachineTarget;

const step = (
  uses: string,
  fields: Partial<AutomationDefinitionStep> = {},
): AutomationDefinitionStep =>
  ({ id: uses.replace('.', '-'), uses, with: {}, ...fields }) as never;

const pastWork = <T>() => {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
};

/** The engine over a real database, with a scripted virtual machine as its target. */
const openWorld = async () => {
  const db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [Automation, AutomationRun, AutomationRunEvent],
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  const queue = new SerialQueue();
  const runs = new AutomationRunsRepository(
    db.getRepository(AutomationRun),
    queue,
  );
  const metrics = new MetricsService();
  const events = new AutomationRunEventBus(
    new AutomationRunEventsRepository(
      db.getRepository(AutomationRunEvent),
      db,
      metrics,
      { readOwnedAttachmentId: async () => null },
      queue,
    ),
    { publish: () => undefined },
  );
  const off = new Set<FeatureFlagKey>();
  const features = {
    isEnabled: (key: FeatureFlagKey) => !off.has(key),
    assertEnabled: (key: FeatureFlagKey) => {
      if (off.has(key)) throw new ConflictException(`${key} is turned off.`);
    },
  };
  const power = {
    start: jest.fn(async () => ({ alreadyRunning: false })),
    shutdown: jest.fn(async () => undefined),
    forceOff: jest.fn(async () => undefined),
    restart: jest.fn(async () => undefined),
  } satisfies MachinePowerPort;
  const state = {
    waitFor: jest.fn<Promise<void>, Parameters<MachineStatePort['waitFor']>>(
      async () => undefined,
    ),
  };
  const reauthorize = jest.fn<Promise<void>, [AbortSignal?, string?]>(
    async () => undefined,
  );
  /** The account of the run no longer has the machine. */
  const machineLost = { value: false };
  const assertHeld = () => {
    if (machineLost.value)
      throw new NotFoundException('Virtual machine was not found.');
  };
  const targets = androidWorkflowTargets({}, features);
  targets.register({
    kind: 'virtual-machine',
    noun: 'a virtual machine',
    feature: 'feature.virtual-machines',
    featureOffMessage: '',
    admit: async ({ target }) => {
      if (target.kind !== 'virtual-machine' || target.uuid !== machine.uuid)
        throw new NotFoundException('Virtual machine was not found.');
      return { targetKind: target.kind, targetHostId: target.hostId };
    },
    prepare: async ({ target }) => {
      expect(target.kind).toBe('virtual-machine');
      return {
        grant: { canUseInternet: false },
        binding: { targetProfileMode: null, targetProfileName: null },
        conditionValues: () => {
          assertHeld();
          return { target: { name: 'web' } };
        },
        adapters: () => ({ power, state }),
        reauthorize,
        holdsDuring: () => true,
        confirm: async () => assertHeld(),
        use: async (_grant, _signal, operation) => {
          features.assertEnabled('feature.virtual-machines');
          assertHeld();
          return operation({ power, state });
        },
      };
    },
  });
  const commands = commandRegistry();
  /** The workflow as it is stored now, which a queued run reads again. */
  const saved = { workflow: new Automation() };
  const egress = {
    restoreRun: async () => true,
    restorePending: async () => true,
    assertRunRoutesAvailable: async () => undefined,
  };
  const ephemeral = { delete: () => undefined };
  const execution = new AutomationRunExecutionService(
    runs,
    events,
    {
      resolve: async () => ({
        entity: saved.workflow,
        definition: readStoredAutomationDefinition(
          saved.workflow.definitionJson,
        ),
        ephemeral: false,
      }),
    } as never,
    new AutomationStepExecutorService(
      commands,
      {} as never,
      new AutomationRunnerRecorderService(events),
      new AutomationConditionService(),
    ),
    targets,
    ephemeral as never,
    metrics,
    features as never,
    egress as never,
    {} as never,
    commands,
  );
  const runner = new AutomationRunnerService(
    runs,
    events,
    ephemeral as never,
    execution,
    metrics,
    features as never,
    commands,
    {} as never,
    new InstanceAdmissionService(),
    egress as never,
    targets,
  );
  const workflowOf = (
    steps: AutomationDefinitionStep[],
    type: WorkflowMachineType = 'virtual-machine',
  ) =>
    (saved.workflow = Object.assign(new Automation(), {
      id: 'workflow',
      ownerUserId: 'owner',
      name: 'Nightly',
      definitionJson: storedDefinitionJson({
        spec: { inputs: [{ key: 'machine', type, required: true }], steps },
      }),
    }));
  const finished = async (id: string) => {
    for (;;) {
      const run = await runs.findById(id);
      if (run?.completedAt) return run;
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  return {
    db,
    runs,
    runner,
    off,
    machineLost,
    power,
    state,
    reauthorize,
    finished,
    edit: workflowOf,
    start: (steps: AutomationDefinitionStep[], target = machine) =>
      runner.enqueue(workflowOf(steps), AutomationRunTrigger.Manual, {
        targetKind: target.kind,
        targetHostId: target.hostId,
        targetDeviceId: target.uuid,
      }),
    /** Requests a run as the controller does. */
    request: new AutomationRunRequestsService(
      runs,
      runner,
      new AutomationsDtoMapper({} as never),
      {
        getEntity: async () => workflowOf([step('machine.shutdown')]),
      } as never,
      { assertOwnerAccess: async () => null } as never,
      {} as never,
    ),
    results: async (runId: string) =>
      (
        await db.query<{ resultJson: string }[]>(
          'SELECT resultJson FROM automation_run_step_results WHERE runId = ? ORDER BY sequence',
          [runId],
        )
      ).map(({ resultJson }) => JSON.parse(resultJson) as AutomationStepResult),
  };
};

describe('a workflow run on a virtual machine', () => {
  let world: Awaited<ReturnType<typeof openWorld>>;

  beforeEach(async () => {
    world = await openWorld();
  });

  afterEach(async () => {
    world.runner.onModuleDestroy();
    await world.db.destroy();
  });

  it('runs its power steps in order, with Android turned off', async () => {
    world.off.add('feature.android');
    const queued = await world.start([
      step('machine.start'),
      step('debug.log', { with: { message: 'Started.' } }),
      step('machine.waitForState', {
        with: { state: 'guest-agent', timeoutMs: 60_000 },
      }),
      step('machine.shutdown'),
    ]);
    const run = await world.finished(queued.id);

    expect(run).toMatchObject({
      status: AutomationRunStatus.Success,
      targetKind: 'virtual-machine',
      targetHostId: machine.hostId,
      targetDeviceId: machine.uuid,
    });
    expect(world.state.waitFor).toHaveBeenCalledWith('guest-agent', {
      timeoutMs: 60_000,
      signal: expect.any(AbortSignal),
    });
    // Each command was authorized by its own name.
    expect(world.reauthorize.mock.calls.map(([, command]) => command)).toEqual([
      'machine.start',
      'debug.log',
      'machine.waitForState',
      'machine.shutdown',
    ]);
  });

  it('records a change without an answer as uncertain and sends nothing after it', async () => {
    world.power.start.mockRejectedValue(
      new TargetOperationError('The start may have run.', 'uncertain'),
    );
    const { id } = await world.start([
      step('machine.start'),
      step('machine.shutdown'),
    ]);
    const run = await world.finished(id);

    expect(run).toMatchObject({
      status: AutomationRunStatus.Failed,
      error: 'The start may have run.',
    });
    expect(await world.results(id)).toMatchObject([
      { status: 'failed', output: { commandOutcome: 'uncertain' } },
    ]);
    expect(world.power.start).toHaveBeenCalledTimes(1);
    expect(world.power.shutdown).not.toHaveBeenCalled();
  });

  it('follows onTimeout when a wait reaches its own limit', async () => {
    world.state.waitFor.mockRejectedValue(
      new TargetOperationError(
        'Timed out waiting for the machine to be off.',
        'failed',
      ),
    );
    const { id } = await world.start([
      step('machine.waitForState', {
        onTimeout: { steps: [step('machine.forceOff')] },
      } as never),
    ]);

    expect(await world.finished(id)).toMatchObject({
      status: AutomationRunStatus.Success,
    });
    expect(world.power.forceOff).toHaveBeenCalledTimes(1);
  });

  it('cancels a wait, and only then gives the machine to the next run', async () => {
    const waiting = pastWork<void>();
    world.state.waitFor.mockImplementation((_, { signal }) => {
      waiting.settle();
      return new Promise((_resolve, reject) =>
        signal!.addEventListener('abort', () =>
          reject(signal!.reason as Error),
        ),
      );
    });
    const { id } = await world.start([
      step('machine.waitForState'),
      step('machine.shutdown'),
    ]);
    await waiting.promise;
    await expect(world.start([step('machine.start')])).rejects.toMatchObject({
      response: {
        code: 'workflow_machine_busy',
        message:
          'An automation run is already active for this virtual machine.',
      },
    });

    await expect(world.runner.cancel('owner', id)).resolves.toMatchObject({
      status: AutomationRunStatus.Canceled,
    });
    expect(world.power.shutdown).not.toHaveBeenCalled();
    await world
      .start([step('machine.start')])
      .then((run) => world.finished(run.id));
  });

  it('writes the cancellation after a change that was already sent', async () => {
    const sent = pastWork<void>();
    const answer = pastWork<void>();
    world.power.shutdown.mockImplementation(async () => {
      sent.settle();
      await answer.promise;
      return undefined;
    });
    const { id } = await world.start([step('machine.shutdown')]);
    await sent.promise;
    const cancellation = world.runner.cancel('owner', id);
    await new Promise((resolve) => setImmediate(resolve));
    expect(await world.runs.findById(id)).toMatchObject({
      status: AutomationRunStatus.Running,
    });

    answer.settle();
    await expect(cancellation).resolves.toMatchObject({
      status: AutomationRunStatus.Canceled,
    });
  });

  it.each([
    ['a wait', [step('flow.wait', { with: { durationMs: 1 } })]],
    [
      'a switch on its name',
      [
        {
          id: 'name',
          type: 'switch',
          value: { source: 'runContext', key: 'target.name' },
          cases: [],
          default: [],
        } as never,
      ],
    ],
    ['the end of the run', []],
  ])(
    'fails and frees the machine at %s once its account has lost it',
    async (_, steps) => {
      world.state.waitFor.mockImplementation(async () => {
        world.machineLost.value = true;
      });
      const { id } = await world.start([
        step('machine.waitForState'),
        ...steps,
      ]);

      expect(await world.finished(id)).toMatchObject({
        status: AutomationRunStatus.Failed,
        error: 'Virtual machine was not found.',
      });
      world.machineLost.value = false;
      const next = await world.start([step('machine.shutdown')]);
      expect(await world.finished(next.id)).toMatchObject({
        status: AutomationRunStatus.Success,
      });
    },
  );

  it('stops at the next power step once virtual machines are turned off', async () => {
    world.power.start.mockImplementation(async () => {
      world.off.add('feature.virtual-machines');
      return { alreadyRunning: false };
    });
    const { id } = await world.start([
      step('machine.start'),
      step('machine.shutdown'),
    ]);

    expect(await world.finished(id)).toMatchObject({
      status: AutomationRunStatus.Failed,
      error: 'feature.virtual-machines is turned off.',
    });
    expect(world.power.shutdown).not.toHaveBeenCalled();
  });

  it.each([
    ['a turned off feature', 'is turned off'],
    ['another machine', 'was not found'],
    ['steps for Android', 'because of its steps "android-key" (android.key)'],
  ])('queues nothing for %s', async (what, message) => {
    if (what === 'a turned off feature')
      world.off.add('feature.virtual-machines');
    await expect(
      world.start(
        [
          step('machine.start'),
          ...(what === 'steps for Android' ? [step('android.key')] : []),
        ],
        what === 'another machine'
          ? ({ ...machine, uuid: 'b' } as never)
          : machine,
      ),
    ).rejects.toThrow(message);
    expect(await world.db.getRepository(AutomationRun).count()).toBe(0);
  });

  it('fails before it touches the machine when the workflow got steps for Android since it was queued', async () => {
    const queued = world.start([step('machine.start')]);
    world.edit([step('machine.start'), step('android.key')]);
    const { id } = await queued;

    expect(await world.finished(id)).toMatchObject({
      status: AutomationRunStatus.Failed,
      error: expect.stringContaining('"android-key" (android.key)'),
    });
    expect(world.power.start).not.toHaveBeenCalled();
  });

  it('fails before it touches the machine when the workflow changed its type since it was queued', async () => {
    const queued = world.start([step('debug.log', { with: { message: 'a' } })]);
    world.edit([step('debug.log', { with: { message: 'a' } })], 'android');
    const { id } = await queued;

    expect(await world.finished(id)).toMatchObject({
      status: AutomationRunStatus.Failed,
      error:
        'This workflow is for Android and cannot run on a virtual machine.',
    });
    expect(await world.results(id)).toEqual([]);
  });

  it('refuses a device, also when every step would work there', async () => {
    const log = step('debug.log', { with: { message: 'a' } });
    await expect(
      world.runner.enqueue(world.edit([log]), AutomationRunTrigger.Manual, {
        targetDeviceId: 'phone',
      }),
    ).rejects.toThrow(
      'This workflow is for virtual machines and cannot run on a device.',
    );
    await expect(
      world.runner.enqueue(
        world.edit([log], 'android'),
        AutomationRunTrigger.Manual,
        {
          targetKind: machine.kind,
          targetHostId: machine.hostId,
          targetDeviceId: machine.uuid,
        },
      ),
    ).rejects.toThrow('cannot run on a virtual machine.');
    expect(await world.db.getRepository(AutomationRun).count()).toBe(0);
  });

  describe('requested by target', () => {
    const target = machine;
    const run = (fields: object, grant?: object) =>
      world.request.run(
        'owner',
        'workflow',
        { ownerUserId: 'owner', ...fields },
        grant as never,
      );

    it('answers with the kind and the host of the machine', async () => {
      const answer = await run({ target });
      expect(answer).toMatchObject({
        targetKind: 'virtual-machine',
        targetHostId: machine.hostId,
        targetDeviceId: machine.uuid,
      });
      await world.finished(answer.id);
    });

    it('takes a device by target as by targetDeviceId', async () => {
      const enqueue = jest
        .spyOn(world.runner, 'enqueue')
        .mockResolvedValue({} as never);
      await run({ target: { kind: 'device', id: 'phone' } });
      await run({ targetDeviceId: 'phone' });

      const [byTarget, byId] = enqueue.mock.calls.map(([, , given]) => given);
      expect(byTarget).toEqual(byId);
      expect(byTarget).toMatchObject({ targetDeviceId: 'phone' });
    });

    it.each([
      ['both ways', { targetDeviceId: 'phone' }, 'not both'],
      ['a profile', { profileName: 'work' }, 'takes no attachment'],
      ['a start policy', { startPolicy: 'start-if-needed' }, 'takes no'],
      ['a shortcut', { shortcutInvocation: {} }, 'Shortcuts cannot use'],
    ])('refuses a machine with %s', async (_, fields, message) => {
      await expect(run({ target, ...fields })).rejects.toThrow(message);
    });

    it('refuses a machine for an API run', async () => {
      await expect(run({ target }, { apiTokenId: 'token' })).rejects.toThrow(
        'API runs cannot use a virtual machine',
      );
    });
  });
});

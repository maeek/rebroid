import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types';
import { containerEngineHostId } from '@rebroid/core/automation/target-capabilities';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import {
  AutomationRun,
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import type { AutomationRunTargetOptions } from './automation-runner-options';
import { machineRunOptions } from './automation-target-request';
import { storedDefinitionJson } from '../testing/stored-definition-json';
import {
  machine,
  openVirtualMachineRunWorld,
  step,
} from '../testing/virtual-machine-run-world';

const pastWork = <T>() => {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
};

describe('a workflow run on a virtual machine', () => {
  let world: Awaited<ReturnType<typeof openVirtualMachineRunWorld>>;

  beforeEach(async () => {
    world = await openVirtualMachineRunWorld();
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

  it.each([
    ['running', () => world.state.read, 'success', 2],
    [
      'off',
      () =>
        world.state.read.mockResolvedValue({
          state: 'off',
          health: null,
        } as never),
      'success',
      1,
    ],
    [
      'not answering',
      () => world.state.read.mockRejectedValue(new Error('No answer.')),
      'success',
      1,
    ],
    [
      'lost to the account',
      () => (world.machineLost.value = true),
      'failed',
      1,
    ],
  ])(
    'shows its end only while the machine has something to show: %s',
    async (_, prepare, status, steps) => {
      world.power.shutdown.mockImplementation(async () => {
        prepare();
        return 'requested';
      });
      const closing = step('debug.log', {
        with: { message: 'Stands in for the picture.' },
      });
      const { id } = await world.runner.enqueue(
        world.edit([step('machine.shutdown'), closing]),
        AutomationRunTrigger.Manual,
        { ...machineRunOptions(machine), endsWithPicture: true },
      );
      expect(await world.finished(id)).toMatchObject({ status });
      expect(await world.results(id)).toHaveLength(steps);
    },
  );

  it('keeps what a failed step found out, for its result and for later steps', async () => {
    world.power.start.mockRejectedValue(
      new TargetOperationError('The start failed.', 'failed', {
        data: { exitCode: 3 },
      }),
    );
    const { id } = await world.start([
      step('machine.start', {
        onFailure: {
          steps: [
            step('debug.log', {
              with: {
                message: {
                  $ref: {
                    source: 'stepOutput',
                    stepId: 'machine-start',
                    outputKey: 'summary',
                  },
                },
              },
            }),
          ],
        },
      }),
    ]);
    await world.finished(id);

    expect((await world.results(id))[0]).toMatchObject({
      status: 'failed',
      error: 'The start failed.',
      output: {
        exitCode: 3,
        summary: 'The start failed.',
        commandOutcome: 'failed',
      },
    });
  });

  it('does not ask the web service before it looks for the machine', async () => {
    await expect(
      world.start([step('machine.start')], {
        ...machine,
        uuid: 'a0000000-0000-4000-8000-000000000009' as never,
      }),
    ).rejects.toThrow('Virtual machine was not found.');
    expect(world.authorization.assertAllowed).not.toHaveBeenCalled();
  });

  it('refuses a workflow that waits for a state no virtual machine has', async () => {
    await expect(
      world.start([
        step('machine.waitForState', { with: { state: 'sleeping' } }),
      ]),
    ).rejects.toThrow(
      'This workflow cannot run on a virtual machine because of its steps "machine-waitForState" (machine.waitForState with the state "sleeping").',
    );
  });

  it('follows onTimeout when a wait reaches its own limit', async () => {
    world.state.waitFor.mockRejectedValue(
      new TargetOperationError(
        'Timed out waiting for the machine to be off.',
        'failed',
        { timedOut: true },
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

  describe('with snapshots', () => {
    const steps = [
      step('machine.createSnapshot', {
        with: { name: { $input: 'release' } },
      } as never),
      step('machine.revertSnapshot', { with: { name: 'base' } } as never),
    ];
    const enqueue = async (release: string) =>
      world.runner.enqueue(
        Object.assign(world.edit(steps), {
          definitionJson: storedDefinitionJson({
            spec: {
              inputs: [
                { key: 'machine', type: 'virtual-machine', required: true },
                { key: 'release', type: 'text', required: true },
              ],
              steps,
            },
          }),
        }),
        AutomationRunTrigger.Manual,
        {
          targetKind: machine.kind,
          targetHostId: machine.hostId,
          targetDeviceId: machine.uuid,
          inputs: { release },
        },
      );

    it('names one by an input of the workflow, and authorizes each step', async () => {
      const { id } = await enqueue('v1.2');
      expect(await world.finished(id)).toMatchObject({
        status: AutomationRunStatus.Success,
      });
      expect(world.snapshots.create).toHaveBeenCalledWith(
        { name: 'v1.2', description: undefined },
        expect.any(AbortSignal),
      );
      expect(world.snapshots.revert).toHaveBeenCalledWith(
        'base',
        expect.any(AbortSignal),
      );
      expect(
        world.reauthorize.mock.calls.map(([, command]) => command),
      ).toEqual(['machine.createSnapshot', 'machine.revertSnapshot']);
    });

    it('refuses an input that is no name for a snapshot before the run is queued', async () => {
      await expect(enqueue('v 1/2')).rejects.toThrow(
        'The inputs for workflow step "machine-createSnapshot" are invalid.',
      );
      expect(world.snapshots.create).not.toHaveBeenCalled();
    });

    it('does not repeat a revert without an answer', async () => {
      world.snapshots.revert.mockRejectedValue(
        new TargetOperationError('The revert may have run.', 'uncertain'),
      );
      const { id } = await enqueue('v1.2');
      expect(await world.finished(id)).toMatchObject({
        status: AutomationRunStatus.Failed,
        error: 'The revert may have run.',
      });
      expect(world.snapshots.revert).toHaveBeenCalledTimes(1);
    });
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
      return 'requested';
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

  describe('requested again with the key of a shortcut', () => {
    const shortcutInvocation = {
      shortcutId: 'shortcut',
      shortcutRevision: 1,
      invocationKey: 'key',
    };
    const launch = (
      target: Partial<AutomationRunTargetOptions>,
      type: WorkflowMachineType = 'virtual-machine',
    ) =>
      world.runner.enqueue(
        world.edit([step('machine.shutdown')], type),
        AutomationRunTrigger.Manual,
        { ...target, shortcutInvocation },
      );

    it('gets the first run on the same machine, and none on its UUID on another host', async () => {
      const first = await launch(machineRunOptions(machine));
      await expect(launch(machineRunOptions(machine))).resolves.toMatchObject({
        id: first.id,
      });
      await world.finished(first.id);
      await expect(
        launch(machineRunOptions({ ...machine, hostId: 'host-b' as never })),
      ).rejects.toThrow('different shortcut, revision, machine');
      expect(await world.db.getRepository(AutomationRun).count()).toBe(1);
      expect(world.power.shutdown).toHaveBeenCalledTimes(1);
    });

    it('gets the first run on a container by its name', async () => {
      world.targets.register({
        kind: 'container',
        feature: 'feature.docker',
        featureOffMessage: '',
        admit: async () => ({
          targetKind: 'container',
          targetHostId: containerEngineHostId,
          targetAttachmentId: 'f'.repeat(64),
        }),
        prepare: async () => {
          throw new Error('Not needed here.');
        },
      });
      const web = machineRunOptions({ kind: 'container', name: 'web' });
      const first = await launch(web, 'docker');
      await expect(launch(web, 'docker')).resolves.toMatchObject({
        id: first.id,
      });
      await world.finished(first.id);
    });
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
      const enqueue = vi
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
    ])('refuses a machine with %s', async (_, fields, message) => {
      await expect(run({ target, ...fields })).rejects.toThrow(message);
    });

    it('hands the invocation of a shortcut to the runner, for a container too', async () => {
      const enqueue = vi
        .spyOn(world.runner, 'enqueue')
        .mockResolvedValue({} as never);
      const shortcutInvocation = {
        shortcutId: 'shortcut',
        shortcutRevision: 1,
        invocationKey: 'key',
      };
      await run({ target, shortcutInvocation });
      await run({
        target: { kind: 'container', name: 'web' },
        shortcutInvocation,
      });

      const [onMachine, onContainer] = enqueue.mock.calls.map(
        ([, , given]) => given,
      );
      expect(onMachine).toEqual({
        ...machineRunOptions(target),
        shortcutInvocation,
      });
      expect(onContainer).toMatchObject({
        targetKind: 'container',
        targetDeviceId: 'web',
        shortcutInvocation,
      });
      await expect(
        run({ target, shortcutInvocation, useCurrentProfile: true }),
      ).rejects.toThrow('takes no attachment');
    });

    describe('through the API', () => {
      const apiRun = (fields: object = {}) =>
        world.request.runFromApi('workflow', {
          ownerUserId: 'owner',
          apiTokenId: 'token',
          target,
          ...fields,
        });
      const once = {
        deliveryKey: 'a'.repeat(64),
        requestDigest: 'b'.repeat(64),
      };

      it('runs on the machine, with the token as part of what is authorized', async () => {
        const prepare = vi.spyOn(
          world.targets.providerOf('virtual-machine'),
          'prepare',
        );
        const { id } = await apiRun();

        expect(await world.finished(id)).toMatchObject({
          status: AutomationRunStatus.Success,
          trigger: AutomationRunTrigger.Api,
          targetKind: 'virtual-machine',
          targetHostId: machine.hostId,
        });
        const [{ authorization }] = prepare.mock.calls[0];
        await authorization.authorize({ operation: 'attach' });
        expect(world.authorization.assertAllowed).toHaveBeenCalledWith(
          'owner',
          expect.anything(),
          target,
          expect.objectContaining({ apiTokenId: 'token' }),
          undefined,
        );
      });

      it('runs a request with the same key once, also after the machine is gone', async () => {
        const first = await apiRun(once);
        await world.finished(first.id);
        world.admit.mockImplementation(() => {
          throw new NotFoundException('Virtual machine was not found.');
        });

        await expect(apiRun(once)).resolves.toEqual(first);
        await expect(
          apiRun({ ...once, requestDigest: 'c'.repeat(64) }),
        ).rejects.toThrow(ConflictException);
        expect(await world.db.getRepository(AutomationRun).count()).toBe(1);
      });

      it('says that the machine is busy only to its owner', async () => {
        const waiting = pastWork<void>();
        world.state.waitFor.mockImplementation((_, { signal }) => {
          waiting.settle();
          return new Promise((_resolve, reject) =>
            signal!.addEventListener('abort', () =>
              reject(signal!.reason as Error),
            ),
          );
        });
        const { id } = await world.start([step('machine.waitForState')]);
        await waiting.promise;
        await expect(apiRun()).rejects.toMatchObject({
          response: { code: 'workflow_machine_busy' },
        });
        world.admit.mockImplementation(() => {
          throw new NotFoundException('Virtual machine was not found.');
        });
        await expect(apiRun()).rejects.toThrow(NotFoundException);
        await world.runner.cancel('owner', id);
      });
    });
  });
});

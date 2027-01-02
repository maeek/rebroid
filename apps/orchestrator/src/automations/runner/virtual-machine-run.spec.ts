import { assistantSource } from '@rebroid/core/access/headers';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { RequestSource } from '@rebroid/core/access/headers';
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types';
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
  });

  describe('requested by target', () => {
    const target = machine;
    const run = (fields: object, askedBy?: RequestSource) =>
      world.request.run(
        'owner',
        'workflow',
        { ownerUserId: 'owner', ...fields },
        askedBy,
      );

    it.each([
      ['both ways', { targetDeviceId: 'phone' }, 'not both'],
      ['a profile', { profileName: 'work' }, 'takes no attachment'],
      ['a start policy', { startPolicy: 'start-if-needed' }, 'takes no'],
    ])('refuses a machine with %s', async (_, fields, message) => {
      await expect(run({ target, ...fields })).rejects.toThrow(message);
    });

    it('starts a workflow without a machine, for an assistant and with the object it picked', async () => {
      const template = { kind: 'vm-template' as const, id: 'debian' };
      const workflow = world.edit(
        [
          step('rebroid.vm.createFromTemplate', {
            with: { template: { $input: 'template' } },
          }),
        ],
        null,
        [{ key: 'template', type: 'resource', kind: template.kind }],
      );
      workflow.inputRevision = 0;
      await expect(run({ profileName: 'work' })).rejects.toThrow(
        'without a machine takes no',
      );
      const { id, ...answer } = await run(
        {
          inputs: { template: JSON.stringify({ id: template.id }) },
          inputRevision: 0,
        },
        assistantSource('codex'),
      );
      expect(answer).not.toHaveProperty('targetDeviceId');
      await expect(world.finished(id)).resolves.toMatchObject({
        status: 'success',
      });
      expect(world.act.mock.calls[0][0]).toMatchObject({
        origin: { trigger: 'manual', assistant: 'codex' },
        with: { template: { id: template.id } },
      });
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
  });
});

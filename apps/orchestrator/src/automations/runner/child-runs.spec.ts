import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AutomationDefinitionStep,
  AutomationMachinesStep,
} from '@rebroid/core/automation/definition';
import type { ManagementAction } from '@rebroid/core/automation/management/action';
import type * as FindAction from '@rebroid/core/automation/management/find-action';
import { noMachineHostId } from '@rebroid/core/automation/stored-target';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import { unusedManagement } from '../testing/run-management';
import {
  machine,
  openVirtualMachineRunWorld,
  otherMachines,
  step,
} from '../testing/virtual-machine-run-world';
import type { AutomationExecutionState } from './automation-runner-execution.types';
import { AutomationRunStartPolicy } from './automation-runner-options';
import { ChildRunStepsService } from './child-run-steps.service';
import type { StartChildRun } from './child-runs';

const [second, third] = otherMachines;

/** A kind of action that the release does not have yet. */
const list: ManagementAction = {
  uses: 'rebroid.vm.list',
  rule: 'vm.read',
  reads: true,
  fields: {},
  outputs: [
    {
      key: 'machines',
      label: '',
      type: 'array',
      description: '',
      kind: 'virtual-machine',
    },
  ],
};
vi.mock('@rebroid/core/automation/management/find-action', async (original) => {
  const actual = await original<typeof FindAction>();
  return {
    managementAction: (uses: string) =>
      uses === list.uses ? list : actual.managementAction(uses),
  };
});

let world: Awaited<ReturnType<typeof openVirtualMachineRunWorld>>;
beforeEach(async () => {
  world = await openVirtualMachineRunWorld();
});
afterEach(async () => {
  world.runner.onModuleDestroy();
  await world.db.destroy();
});

const block = (
  fields: Partial<AutomationMachinesStep> = {},
): AutomationMachinesStep => ({
  id: 'all',
  type: 'machines',
  machineType: 'virtual-machine',
  on: [machine, { ...second, label: 'db' }, third],
  steps: [step('machine.start')],
  ...fields,
});
const wait = (fields: Partial<AutomationDefinitionStep> = {}) =>
  step('flow.wait', { id: 'wait', with: { durationMs: 1 }, ...fields });
const hang = step('flow.wait', { id: 'hang', with: { durationMs: 60_000 } });
const always = (
  ...steps: AutomationDefinitionStep[]
): AutomationDefinitionStep => ({ id: 'end', type: 'always', steps });
const runWorkflow = (id: string, fields: object = {}) =>
  step('workflow.run', {
    id: 'call',
    with: { workflow: { id }, ...fields },
  });
const ref = (stepId: string, outputKey: string) => ({
  source: 'stepOutput' as const,
  stepId,
  outputKey,
});
const remove = (named: unknown) =>
  step('rebroid.vm.delete', {
    id: 'remove',
    with: { machine: named, disks: 'own' },
  });
const ownMachine = { $ref: { source: 'runContext', key: 'target' } };

const childrenOf = async (runId: string) =>
  (await world.runs.listChildren('owner', runId)).map(({ run }) => run);
const resultOf = async (runId: string, stepId: string) =>
  (await world.results(runId)).find((result) => result.stepId === stepId);
/** Fails each use of these machines. */
const breakMachines = (...broken: { uuid: string }[]) =>
  world.use.mockImplementation(async ({ uuid }) => {
    if (broken.some((other) => other.uuid === uuid))
      throw new Error('No power.');
  });
const childRunning = (runId: string) =>
  vi.waitFor(async () => {
    const child = (await childrenOf(runId)).at(-1);
    expect(child?.status).toBe('running');
    return child!;
  });

describe('a block on machines', () => {
  it('runs its steps on one machine after another, each with what the earlier steps gave', async () => {
    const order: string[] = [];
    world.use.mockImplementation(async ({ uuid }) => {
      if (order.at(-1) !== uuid) order.push(uuid);
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (order.at(-1) !== uuid) order.push(uuid);
    });
    const { id } = await world.startAlone([
      wait(),
      block({
        steps: [
          step('machine.start'),
          {
            id: 'check',
            type: 'condition',
            condition: {
              groups: [
                {
                  conditions: [
                    { value: ref('wait', 'summary'), operator: 'isNotEmpty' },
                  ],
                },
              ],
            },
            then: [wait({ id: 'seen' })],
          },
        ],
      }),
    ]);
    expect(await world.finished(id)).toMatchObject({ status: 'success' });
    expect(order).toEqual([machine, second, third].map(({ uuid }) => uuid));
    const children = await childrenOf(id);
    expect(children).toMatchObject(
      [machine, second, third].map(({ uuid }) => ({
        automationId: 'workflow',
        parentStepId: 'all',
        trigger: 'manual',
        status: 'success',
        targetDeviceId: uuid,
      })),
    );
    expect(await resultOf(children[2].id, 'seen')).toBeDefined();
    expect((await resultOf(id, 'all'))?.output).toMatchObject({
      summary: 'Succeeded on 3 of 3 machines.',
      succeeded: 3,
      failed: 0,
    });
    // Nobody looks for them in a list, and the machine still has them.
    const history = await world.runs.searchHistory('workflow', {
      ownerUserId: 'owner',
    });
    expect(history.items.map(({ run }) => run.id)).toEqual([id]);
  });

  it.each([
    ['finish', 3, 'failed'],
    ['stop', 2, 'failed'],
    ['ignore', 3, 'success'],
  ] as const)(
    'goes on after a machine that failed as it says: %s',
    async (onMachineFailure, started, status) => {
      breakMachines(second);
      const { id } = await world.startAlone([block({ onMachineFailure })]);
      const run = await world.finished(id);
      expect(run.status).toBe(status);
      expect(await childrenOf(id)).toHaveLength(started);
      expect(await resultOf(id, 'all')).toMatchObject({
        status: status === 'failed' ? 'failed' : 'success',
        output: { failed: 1, failedNames: 'db' },
      });
      if (status === 'failed')
        expect(run.error).toContain('Failed on 1 of 3 machines. db: ');
    },
  );

  it.each([
    ['fail', 'failed', { skipped: 0, failed: 1 }],
    ['skip', 'success', { skipped: 1, failed: 0 }],
  ] as const)(
    'does not wait for a machine in use: %s',
    async (whenBusy, status, output) => {
      const other = await world.start([hang], second);
      await vi.waitFor(async () =>
        expect((await world.runs.findById(other.id))?.status).toBe('running'),
      );
      const { id } = await world.startAlone([block({ whenBusy })]);
      expect(await world.finished(id)).toMatchObject({ status });
      expect((await resultOf(id, 'all'))?.output).toMatchObject(output);
      expect(await childrenOf(id)).toHaveLength(2);
      await world.runner.cancel('owner', other.id);
    },
  );

  it('never takes the machine that the run itself holds', async () => {
    const { id } = await world.start([block({ whenBusy: 'skip' })]);
    expect((await world.finished(id)).error).toContain(
      'The workflow that started this run is using that machine.',
    );
    expect(await childrenOf(id)).toHaveLength(2);

    // Nor does a step on another machine change it.
    const other = await world.start([
      block({ on: [second], steps: [remove(machine)] }),
    ]);
    expect((await world.finished(other.id)).error).toContain(
      'The workflow that started this run is using that machine.',
    );
    expect(world.act).not.toHaveBeenCalled();
  });

  it('asks for the rights on each machine when its turn comes', async () => {
    world.admit.mockImplementation(({ target }) => {
      if (target.kind === 'virtual-machine' && target.uuid === second.uuid)
        throw new Error('not allowed');
    });
    const { id } = await world.startAlone([block()]);
    expect(await world.finished(id)).toMatchObject({ status: 'failed' });
    expect(
      (await childrenOf(id)).map(({ targetDeviceId }) => targetDeviceId),
    ).toEqual([machine.uuid, third.uuid]);
  });

  it('cleans up on a machine before the next one has its turn, and on each that was created at the end', async () => {
    world.power.start.mockRejectedValueOnce(new Error('No power.'));
    world.act.mockImplementation(async ({ uses, run }) => ({
      state: 'done',
      outputs:
        uses === 'rebroid.vm.createFromTemplate'
          ? {
              machine: world.act.mock.calls.length === 1 ? second : third,
              name: run.stepId,
            }
          : {},
      text: 'Done.',
    }));
    const { id } = await world.startAlone([
      {
        id: 'twice',
        type: 'repeat',
        count: 2,
        maxIterations: 2,
        steps: [
          step('rebroid.vm.createFromTemplate', {
            id: 'create',
            with: { template: { id: 'template' }, start: true },
          }),
        ],
      },
      block({ on: [machine], steps: [step('machine.start'), always(wait())] }),
      always(
        block({
          id: 'clean',
          on: ref('create', 'machine'),
          steps: [remove(ownMachine)],
        }),
      ),
    ]);
    expect(await world.finished(id)).toMatchObject({ status: 'failed' });
    const [failed, ...cleaned] = await childrenOf(id);
    expect(await resultOf(failed.id, 'wait')).toMatchObject({
      status: 'success',
    });
    expect(cleaned).toMatchObject([
      { targetDeviceId: second.uuid, status: 'success' },
      { targetDeviceId: third.uuid, status: 'success' },
    ]);
    // The run that created them knows that runs of its own deleted them.
    const { createdJson } = (await world.runs.findById(id))!;
    expect(JSON.parse(createdJson ?? '[]')).toMatchObject([
      { deleted: true },
      { deleted: true },
    ]);
  });

  it('stops on every level, lets the machine clean up and ends that with a second stop', async () => {
    const { id } = await world.startAlone([
      block({ steps: [step('machine.start'), hang, always(hang)] }),
      always(wait()),
    ]);
    const child = await childRunning(id);
    await vi.waitFor(async () =>
      expect(await resultOf(child.id, 'machine-start')).toBeDefined(),
    );
    const stopped = world.runner.cancel('owner', id);
    await vi.waitFor(() => expect(world.runner.isCleaningUp(id)).toBe(true));
    await world.runner.cancel('owner', id);
    await stopped;
    expect(await world.finished(id)).toMatchObject({ status: 'canceled' });
    expect(await childrenOf(id)).toMatchObject([{ status: 'canceled' }]);
    // The second stop was about the machine. The end of the workflow itself still had its turn.
    expect(await resultOf(id, 'wait')).toMatchObject({ status: 'success' });
  });
});

it('starts a device only when the block says so, and never asks that of a connected one', async () => {
  const startChild = vi.fn<StartChildRun>(async () => ({
    runId: 'child',
    status: 'success',
    error: null,
  }));
  const service = new ChildRunStepsService(
    {} as never,
    {} as never,
    {
      providerOf: () => ({
        find: async ({ id }: { id: string }) =>
          id === 'phone'
            ? { attachment: { id: 'usb', connectsForRuns: false } }
            : {},
      }),
    } as never,
  );
  const devices = block({
    machineType: 'android',
    on: ['managed', 'phone'].map((id) => ({ kind: 'device', id })),
    startIfNeeded: true,
  });
  const state = {
    asParent: {
      run: { ownerUserId: 'owner' },
      options: {},
      workflow: { definition: { spec: { inputs: [], steps: [devices] } } },
    },
    management: unusedManagement(),
    startChild,
  } as unknown as AutomationExecutionState;
  await service.runOnMachines(
    devices,
    service.machinesOf(devices, state, { atEnd: false }),
    state,
    {
      signal: new AbortController().signal,
      atEnd: false,
      report: () => undefined,
    },
  );
  expect(startChild.mock.calls.map(([, { options }]) => options)).toEqual([
    {
      targetDeviceId: 'managed',
      currentProfileOnly: true,
      startPolicy: AutomationRunStartPolicy.StartIfNeeded,
    },
    { targetDeviceId: 'phone' },
  ]);
});

describe('a run that a webhook started', () => {
  const start = (
    steps: AutomationDefinitionStep[],
    grant = async () => undefined as void,
  ) =>
    world.startAlone(steps, AutomationRunTrigger.Webhook, {
      assertWebhookGrant: grant,
    });

  it('keeps its rules on the machines of a block', async () => {
    world.act.mockImplementation(async () => ({
      state: 'done',
      outputs: { machines: [second] },
      text: 'Done.',
    }));
    const { id } = await start([
      step('rebroid.vm.list', { id: 'list' }),
      block({
        id: 'found',
        on: ref('list', 'machines'),
        steps: [remove(ownMachine)],
        onMachineFailure: 'ignore',
      }),
      block({
        on: [machine],
        steps: [{ ...remove(ownMachine), id: 'written' } as never],
      }),
    ]);
    expect(await world.finished(id)).toMatchObject({ status: 'success' });
    const [found, written] = await childrenOf(id);
    expect(found).toMatchObject({
      trigger: 'webhook',
      status: 'failed',
      error: expect.stringContaining('a webhook started the run'),
    });
    expect(written).toMatchObject({ trigger: 'webhook', status: 'success' });
    expect(world.authorization.assertAllowed).toHaveBeenCalledWith(
      'owner',
      expect.anything(),
      machine,
      expect.objectContaining({ webhook: true }),
    );
  });

  it('still cleans up on machines when the webhook is gone', async () => {
    let isGone = false;
    const { id } = await start(
      [
        wait({ with: { durationMs: 200 } } as never),
        always(block({ on: [machine], steps: [remove(ownMachine)] })),
      ],
      async () => {
        if (isGone) throw new Error('The webhook was deleted.');
      },
    );
    await vi.waitFor(async () =>
      expect((await world.runs.findById(id))?.status).toBe('running'),
    );
    isGone = true;
    expect(await world.finished(id)).toMatchObject({ status: 'success' });
    expect(await childrenOf(id)).toMatchObject([{ status: 'success' }]);
  });

  it('runs no other workflow, whose text nobody approved, and no container', async () => {
    world.saveOther('other', [wait()]);
    await expect(
      start([block({ steps: [runWorkflow('other')] })]),
    ).rejects.toThrow('run another workflow');
    await expect(
      start([
        block({
          machineType: 'docker',
          on: [{ kind: 'container', name: 'web' }],
        }),
      ]),
    ).rejects.toThrow('Docker containers');
  });
});

describe('workflow.run', () => {
  it('runs the other workflow on a machine with its inputs and gives how it went', async () => {
    world.saveOther(
      'other',
      [step('machine.start'), remove(ownMachine)],
      'virtual-machine',
      [{ key: 'branch', type: 'text', required: true }],
    );
    const { id } = await world.startAlone([
      runWorkflow('other', { machine, inputs: { branch: 'main' } }),
      {
        ...runWorkflow('other', { machine }),
        id: 'without',
        onFailure: 'continue',
      } as never,
    ]);
    expect(await world.finished(id)).toMatchObject({ status: 'success' });
    const [child] = await childrenOf(id);
    expect(child).toMatchObject({
      automationId: 'other',
      targetDeviceId: machine.uuid,
      parentStepId: 'call',
    });
    expect(await resultOf(id, 'call')).toMatchObject({
      output: { runId: child.id, status: 'success' },
    });
    expect(await resultOf(id, 'without')).toMatchObject({
      output: {
        runId: null,
        status: 'failed',
        summary: expect.stringContaining('"branch"'),
      },
    });
  });

  it('holds the other workflow to the limits of every assistant that wrote or started the first', async () => {
    world.saveOther('other', [step('rebroid.vm.list', { id: 'list' })]);
    const start = async (changedBy: string | null, assistant?: string) => {
      const workflow = world.edit([runWorkflow('other')], null);
      workflow.changedByAssistants = changedBy;
      const { id } = await world.runner.enqueue(
        workflow,
        AutomationRunTrigger.Schedule,
        { ...(assistant && { assistant }) },
      );
      expect(await world.finished(id)).toMatchObject({ status: 'success' });
      // Of the child, whose workflow a person wrote.
      return world.act.mock.calls.at(-1)![0].origin.assistant;
    };
    expect(await start(null)).toBeUndefined();
    expect(world.authorization.assertAllowed).not.toHaveBeenCalledWith(
      'owner',
      expect.anything(),
      null,
      expect.objectContaining({ assistant: expect.anything() }),
      expect.anything(),
    );
    expect(await start('codex')).toBe('codex');
    expect(world.authorization.assertAllowed).toHaveBeenLastCalledWith(
      'owner',
      expect.anything(),
      null,
      expect.objectContaining({ assistant: 'codex' }),
      expect.anything(),
    );
    expect(await start(null, 'claude')).toBe('claude');
    expect(await start('codex', 'claude')).toBe('claude,codex');
  });

  it('lets two runs have the same workflow without a machine at once', async () => {
    world.saveOther('other', [hang]);
    const first = await world.startAlone([runWorkflow('other')]);
    const child = await childRunning(first.id);
    const { id } = await world.start([runWorkflow('other')]);
    const next = await childRunning(id);
    expect([child, next]).toMatchObject(
      [child, next].map((run) => ({
        targetHostId: noMachineHostId,
        targetDeviceId: run.id,
      })),
    );
    await world.runner.cancel('owner', next.id);
    expect(await world.finished(id)).toMatchObject({
      status: 'failed',
      error: 'Workflow "other" was canceled: Canceled by user.',
    });
    await world.runner.cancel('owner', first.id);
  });

  it('cancels the other workflow when its time is up', async () => {
    world.saveOther('other', [hang, always(wait())]);
    const { id } = await world.startAlone([
      { ...runWorkflow('other'), timeoutMs: 300 } as never,
    ]);
    expect((await world.finished(id)).error).toContain('was canceled');
    const [child] = await childrenOf(id);
    expect(child).toMatchObject({ status: 'canceled' });
    expect(await resultOf(child.id, 'wait')).toBeDefined();
  });

  it('does not nest without an end', async () => {
    for (const [index, name] of ['a', 'b', 'c', 'd', 'e'].entries())
      world.saveOther(name, [runWorkflow(String.fromCharCode(98 + index))]);
    const deep = await world.finished(
      (await world.startAlone([runWorkflow('a')])).id,
    );
    expect(deep.error).toContain('5 levels deep');
    world.saveOther('b', [runWorkflow('a')]);
    const round = await world.finished(
      (await world.startAlone([runWorkflow('a')])).id,
    );
    expect(round.error).toContain('"a" led to this step');
  });

  it('does not repeat a workflow with a step that may have been done', async () => {
    world.saveOther('other', [remove(machine)]);
    world.act.mockRejectedValue(
      new TargetOperationError('The answer was lost.', 'uncertain'),
    );
    const { id } = await world.startAlone([
      {
        id: 'twice',
        type: 'repeat',
        count: 2,
        maxIterations: 2,
        steps: [{ ...runWorkflow('other'), onFailure: 'continue' } as never],
      },
    ]);
    expect((await world.finished(id)).error).toContain(
      'may already have been done',
    );
    expect(world.act).toHaveBeenCalledOnce();
  });

  it('does not repeat one that was canceled before such a step had its answer', async () => {
    world.saveOther('other', [remove(machine)]);
    let lose!: (error: Error) => void;
    world.act.mockImplementation(
      () => new Promise((_resolve, reject) => (lose = reject)),
    );
    const { id } = await world.startAlone([
      {
        id: 'twice',
        type: 'repeat',
        count: 2,
        maxIterations: 2,
        steps: [
          {
            ...runWorkflow('other'),
            timeoutMs: 300,
            onTimeout: 'continue',
          } as never,
        ],
      },
    ]);
    await vi.waitFor(() => expect(world.act).toHaveBeenCalledOnce());
    const child = await childRunning(id);
    await vi.waitFor(() =>
      expect(world.runner.isCleaningUp(child.id)).toBe(true),
    );
    lose(new TargetOperationError('The answer was lost.', 'uncertain'));
    expect((await world.finished(id)).error).toContain(
      'may already have been done',
    );
    expect(world.act).toHaveBeenCalledOnce();
  });
});

it('fails the run and those it started when the orchestrator restarts', async () => {
  const { id } = await world.startAlone([block({ steps: [hang] })]);
  const child = await childRunning(id);
  await world.runner.onApplicationBootstrap();
  for (const runId of [id, child.id])
    expect(await world.runs.findById(runId)).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('restarted'),
    });
});

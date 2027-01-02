import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AutomationDefinitionStep } from '@rebroid/core/automation/definition';
import type { ManagementAction } from '@rebroid/core/automation/management/action';
import type * as FindAction from '@rebroid/core/automation/management/find-action';
import type { ActDone } from '@rebroid/core/automation/management/act-contract';
import { noMachineHostId } from '@rebroid/core/automation/stored-target';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import { Automation } from '../entities/automation.entity';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import { AutomationsDtoMapper } from '../services/automations-dto-mapper.service';
import {
  machine,
  openVirtualMachineRunWorld,
  step,
} from '../testing/virtual-machine-run-world';

const field = {
  machine: { type: 'resource', kind: 'virtual-machine', required: true },
} as const;
/** Kinds of actions that the release does not have yet. */
const more: Record<string, ManagementAction> = {
  'rebroid.vm.rebuild': {
    uses: 'rebroid.vm.rebuild',
    rule: 'vm.rebuild',
    fields: field,
    outputs: [],
    heldMachine: 'again',
  },
  'rebroid.vm.pair': {
    uses: 'rebroid.vm.pair',
    rule: 'vm.write',
    fields: { ...field, other: field.machine },
    outputs: [],
  },
  'rebroid.vm.list': {
    uses: 'rebroid.vm.list',
    rule: 'vm.read',
    reads: true,
    fields: {},
    outputs: [],
  },
  'rebroid.user.setPassword': {
    uses: 'rebroid.user.setPassword',
    rule: 'user.write',
    fields: { password: { type: 'string', secret: true } },
    outputs: [],
  },
};
vi.mock('@rebroid/core/automation/management/find-action', async (original) => {
  const actual = await original<typeof FindAction>();
  return {
    managementAction: (uses: string) =>
      more[uses] ?? actual.managementAction(uses),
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

const clone = (number: number) => ({
  kind: 'virtual-machine' as const,
  hostId: 'host-a',
  uuid: `b0000000-0000-4000-8000-00000000000${number}`,
});
const made = (number: number): ActDone => ({
  state: 'done',
  outputs: { machine: clone(number), name: `clone-${number}` },
  text: 'Created.',
});
const done: ActDone = { state: 'done', outputs: {}, text: 'Done.' };

const create = step('rebroid.vm.createFromTemplate', {
  id: 'create',
  with: { template: { id: 'template' }, start: true },
});
const createdMachine = {
  $ref: { source: 'stepOutput', stepId: 'create', outputKey: 'machine' },
};
const remove = (
  named: unknown,
  fields: Partial<AutomationDefinitionStep> = {},
) =>
  step('rebroid.vm.delete', {
    id: 'remove',
    with: { machine: named, disks: 'own' },
    ...fields,
  });
const always = (
  ...steps: AutomationDefinitionStep[]
): AutomationDefinitionStep => ({ id: 'end', type: 'always', steps });
const wait = (fields: Partial<AutomationDefinitionStep> = {}) =>
  step('flow.wait', { id: 'wait', with: { durationMs: 1 }, ...fields });
const fail = step('flow.wait', {
  id: 'broken',
  with: { durationMs: 'never' },
});
const when = (key: string, value: unknown): AutomationDefinitionStep => ({
  id: 'check',
  type: 'condition',
  condition: {
    groups: [
      {
        conditions: [
          {
            value: { source: 'runContext', key },
            operator: 'equals',
            compare: { source: 'literal', value },
          },
        ],
      },
    ],
  },
  then: [],
});

/** What was asked of web, in order. */
const asked = () =>
  world.act.mock.calls.map(([{ uses, with: input }]) => ({ uses, input }));
const summaries = async (runId: string) =>
  (await world.results(runId)).map(({ stepId, status }) => [stepId, status]);
const storedCreated = async (runId: string) =>
  JSON.parse((await world.runs.findById(runId))?.createdJson ?? '[]') as {
    ref: unknown;
    deleted?: true;
  }[];
/** Lets the run go on until web was asked for the n-th time. */
const askedTimes = (count: number) =>
  vi.waitFor(() => expect(world.act).toHaveBeenCalledTimes(count));

it('goes on without the machine that a step of the run deleted', async () => {
  const { id } = await world.start([
    remove(machine),
    when('target.name', 'web'),
    wait(),
  ]);
  expect(await world.finished(id)).toMatchObject({ status: 'success' });
  expect(world.act.mock.calls[0][0]).toMatchObject({
    ownerUserId: 'owner',
    origin: { trigger: 'manual' },
    run: { id, workflowName: 'Nightly', stepId: 'remove' },
    heldTarget: machine,
  });
  expect((await world.results(id))[1].output).toMatchObject({ matched: true });
});

it('names the step that ended the machine in a later step that needs it', async () => {
  const { id } = await world.start([remove(machine), step('machine.shutdown')]);
  expect(await world.finished(id)).toMatchObject({
    status: 'failed',
    error: 'The run no longer has its machine, because step "remove" ended it.',
  });
  expect(world.power.shutdown).not.toHaveBeenCalled();
});

it('takes its machine again after a step that replaced it', async () => {
  const { id } = await world.start([
    step('rebroid.vm.rebuild', { id: 'rebuild', with: { machine } }),
    step('machine.shutdown'),
  ]);
  expect(await world.finished(id)).toMatchObject({ status: 'success' });
  expect(world.admit).toHaveBeenCalledTimes(2);
  expect(world.power.shutdown).toHaveBeenCalledTimes(1);
});

it('fails the step when the replaced machine cannot be taken again', async () => {
  world.act.mockImplementation(async () => {
    world.machineLost.value = true;
    world.admit.mockImplementation(() => {
      throw new TargetOperationError('The machine is gone.', 'failed');
    });
    return done;
  });
  const { id } = await world.start([
    step('rebroid.vm.rebuild', { id: 'rebuild', with: { machine } }),
  ]);
  expect((await world.finished(id)).error).toBe(
    'The step was done, but the run could not take its machine again: The machine is gone.',
  );
});

it('refuses to change a machine that another run is working on', async () => {
  let release = () => {};
  world.state.waitFor.mockImplementation(
    () => new Promise((resolve) => (release = resolve)),
  );
  const other = await world.start([
    step('machine.waitForState', { with: { state: 'running' } }),
  ]);
  await vi.waitFor(() => expect(world.state.waitFor).toHaveBeenCalled());
  const { id } = await world.startAlone([remove(machine)]);
  expect((await world.finished(id)).error).toMatch(/already active/);
  expect(world.act).not.toHaveBeenCalled();
  release();
  await world.finished(other.id);
});

it('keeps other runs off a machine while a step deletes it, and lets its own go on', async () => {
  let finish = () => {};
  world.act.mockImplementationOnce(
    () => new Promise((resolve) => (finish = () => resolve(done))),
  );
  const { id } = await world.startAlone([remove(machine)]);
  await askedTimes(1);
  const another = Object.assign(
    new Automation(),
    world.edit([remove(machine)], null),
    { id: 'another' },
  );
  const second = await world.runner.enqueue(
    another,
    AutomationRunTrigger.Manual,
  );
  expect((await world.finished(second.id)).error).toMatch(/already active/);
  await expect(world.start([step('machine.start')])).rejects.toThrow(
    /already active/,
  );
  expect(world.act).toHaveBeenCalledTimes(1);
  finish();
  expect(await world.finished(id)).toMatchObject({ status: 'success' });
  const later = await world.start([step('machine.start')]);
  expect(await world.finished(later.id)).toMatchObject({ status: 'success' });
});

it('runs without a machine, once at a time, and asks web only about the account', async () => {
  let release = () => {};
  world.act.mockImplementation(
    () => new Promise((resolve) => (release = () => resolve(done))),
  );
  const { id } = await world.startAlone([
    step('rebroid.vm.list', { id: 'list' }),
  ]);
  await askedTimes(1);
  await expect(world.startAlone([wait()])).rejects.toThrow(
    'This workflow is already running.',
  );
  release();
  expect(await world.finished(id)).toMatchObject({
    status: 'success',
    targetKind: 'none',
    targetHostId: noMachineHostId,
    targetDeviceId: 'workflow',
  });
  expect(world.authorization.assertAllowed).toHaveBeenCalledWith(
    'owner',
    expect.anything(),
    null,
    expect.objectContaining({ operation: 'attach' }),
    expect.anything(),
  );
  expect(world.act.mock.calls[0][0]).not.toHaveProperty('heldTarget');
});

it.each([
  ['a failure', [create, fail], 'failed'],
  [
    'a time limit',
    [create, wait({ with: { durationMs: 60_000 }, timeoutMs: 1 })],
    'failed',
  ],
  ['success', [create, wait()], 'success'],
])('cleans up after %s', async (_, steps, outcome) => {
  world.act.mockResolvedValueOnce(made(1));
  const { id } = await world.start([
    ...steps,
    always(when('run.outcome', outcome), remove(createdMachine)),
  ]);
  const run = await world.finished(id);
  expect(run.status).toBe(outcome);
  expect(asked()[1].input).toMatchObject({ machine: clone(1) });
  expect(await storedCreated(id)).toMatchObject([
    { stepId: 'create', kind: 'virtual-machine', ref: clone(1), deleted: true },
  ]);
  const results = await world.results(id);
  expect(
    results.find(({ stepId }) => stepId === 'check')?.output,
  ).toMatchObject({ matched: true });
  expect(results.at(-1)).toMatchObject({ stepId: 'end', uses: 'flow.always' });
});

it('waits for a create that was cancelled, and deletes what it made', async () => {
  let answer!: (done: ActDone) => void;
  world.act.mockImplementationOnce(
    () => new Promise((resolve) => (answer = resolve)),
  );
  const { id } = await world.start([create, always(remove(createdMachine))]);
  await askedTimes(1);
  const canceled = world.runner.cancel('owner', id);
  await vi.waitFor(() => expect(world.runner.isCleaningUp(id)).toBe(true));
  expect((await world.runs.findById(id))?.status).toBe('running');
  answer(made(1));
  expect(await canceled).toMatchObject({ status: 'canceled' });
  expect(asked()).toHaveLength(2);
  expect(await storedCreated(id)).toMatchObject([
    { ref: clone(1), deleted: true },
  ]);
});

it('ends the clean-up when the run is stopped once more', async () => {
  world.state.waitFor.mockImplementation(
    (_, { signal }) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason as Error));
      }),
  );
  const { id } = await world.start([
    wait({ with: { durationMs: 60_000 } }),
    always(
      step('machine.waitForState', { with: { state: 'running' } }),
      step('machine.shutdown'),
    ),
  ]);
  await vi.waitFor(async () =>
    expect((await world.runs.findById(id))?.status).toBe('running'),
  );
  const first = world.runner.cancel('owner', id);
  await vi.waitFor(() => expect(world.state.waitFor).toHaveBeenCalled());
  await world.runner.cancel('owner', id);
  expect(await first).toMatchObject({ status: 'canceled' });
  expect(world.power.shutdown).not.toHaveBeenCalled();
  expect((await world.results(id)).at(-1)).toMatchObject({
    stepId: 'end',
    status: 'failed',
  });
});

it('leaves the clean-up out when the run is stopped again before it began', async () => {
  let release!: () => void;
  world.state.waitFor.mockImplementation(
    () => new Promise((resolve) => (release = resolve)),
  );
  const { id } = await world.start([
    step('machine.waitForState', { with: { state: 'running' } }),
    always(step('machine.shutdown')),
  ]);
  await vi.waitFor(() => expect(world.state.waitFor).toHaveBeenCalled());
  const first = world.runner.cancel('owner', id);
  const again = world.runner.cancel('owner', id);
  // The second stop has arrived, and the step still holds the machine.
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(world.runner.isCleaningUp(id)).toBe(false);
  release();
  expect(await first).toMatchObject({ status: 'canceled' });
  await again;
  expect(world.power.shutdown).not.toHaveBeenCalled();
});

it('says of a change whose answer was lost after a stop that it may have been done', async () => {
  let lose!: (error: Error) => void;
  world.act.mockImplementationOnce(
    () => new Promise((_resolve, reject) => (lose = reject)),
  );
  const { id } = await world.start([create, always(remove(createdMachine))]);
  await askedTimes(1);
  const canceled = world.runner.cancel('owner', id);
  await vi.waitFor(() => expect(world.runner.isCleaningUp(id)).toBe(true));
  lose(new TargetOperationError('The answer was lost.', 'uncertain'));
  expect(await canceled).toMatchObject({ status: 'canceled' });
  expect(await world.results(id)).toMatchObject([
    { stepId: 'create', output: { commandOutcome: 'uncertain' } },
    { stepId: 'remove', status: 'skipped' },
    { stepId: 'end', status: 'success' },
  ]);
});

it('runs a step about two created objects once for each pair', async () => {
  for (const number of [1, 2, 3, 4])
    world.act.mockResolvedValueOnce(made(number));
  const { id } = await world.startAlone([
    {
      id: 'twice',
      type: 'repeat',
      count: 2,
      maxIterations: 2,
      steps: [create, { ...create, id: 'second' }],
    },
    always(
      step('rebroid.vm.pair', {
        id: 'pair',
        with: {
          machine: createdMachine,
          other: {
            $ref: {
              source: 'stepOutput',
              stepId: 'second',
              outputKey: 'machine',
            },
          },
        },
      }),
    ),
  ]);
  expect(await world.finished(id)).toMatchObject({ status: 'success' });
  expect(
    asked()
      .slice(4)
      .map(({ input }) => input),
  ).toEqual([
    { machine: clone(1), other: clone(2) },
    { machine: clone(3), other: clone(4) },
  ]);
});

it('still acts on a failure when the account lost a right that another step needs', async () => {
  world.act.mockImplementationOnce(async () => {
    world.authorization.assertAllowed.mockRejectedValue(new Error('No.'));
    throw new TargetOperationError('A limit refuses this.', 'failed');
  });
  const { id } = await world.startAlone([
    create,
    always({
      ...when('run.outcome', 'failed'),
      then: [remove(machine)],
    } as AutomationDefinitionStep),
  ]);
  expect((await world.finished(id)).error).toBe('A limit refuses this.');
  expect(asked().map(({ uses }) => uses)).toEqual([
    'rebroid.vm.createFromTemplate',
    'rebroid.vm.delete',
  ]);
});

it('names only the first few of many failures at the end', async () => {
  world.act.mockRejectedValue(new TargetOperationError('No.', 'failed'));
  const { id } = await world.startAlone([
    wait(),
    always({
      id: 'many',
      type: 'repeat',
      count: 9,
      maxIterations: 9,
      steps: [remove(machine)],
    }),
  ]);
  expect((await world.finished(id)).error).toMatch(
    /^Clean-up failed\.( step "remove": No\.){3} And 6 more\.$/,
  );
});

it('fails a run that went well when its clean-up fails, and still does the rest of it', async () => {
  world.power.forceOff.mockRejectedValue(
    new TargetOperationError('The host is away.', 'failed'),
  );
  const { id } = await world.start([
    wait(),
    always(step('machine.forceOff', { id: 'off' }), step('machine.shutdown')),
  ]);
  expect(await world.finished(id)).toMatchObject({
    status: 'failed',
    error: 'Clean-up failed. step "off": The host is away.',
  });
  expect(world.power.shutdown).toHaveBeenCalledTimes(1);
});

it('keeps the reason of a failed run when its clean-up fails too', async () => {
  world.act.mockRejectedValue(new TargetOperationError('No.', 'failed'));
  const { id } = await world.start([create, always(remove(machine))]);
  expect((await world.finished(id)).error).toBe('No.');
});

it('deletes each thing that a loop created, and skips what was never created', async () => {
  world.act
    .mockResolvedValueOnce(made(1))
    .mockResolvedValueOnce(made(2))
    .mockResolvedValue(done);
  const twice: AutomationDefinitionStep = {
    id: 'twice',
    type: 'repeat',
    count: 2,
    maxIterations: 2,
    steps: [create],
  };
  const { id } = await world.start([twice, always(remove(createdMachine))]);
  expect(await world.finished(id)).toMatchObject({ status: 'success' });
  expect(asked().slice(2)).toMatchObject([
    { input: { machine: clone(1) } },
    { input: { machine: clone(2) } },
  ]);

  world.act.mockRejectedValue(new TargetOperationError('No.', 'failed'));
  const none = await world.start([create, always(remove(createdMachine))]);
  await world.finished(none.id);
  expect(await summaries(none.id)).toEqual([
    ['create', 'failed'],
    ['remove', 'skipped'],
    ['end', 'success'],
  ]);
});

it('goes through a list and gives each round its entry', async () => {
  const entry = {
    $ref: { source: 'stepOutput', stepId: 'each', outputKey: 'item' },
  };
  const { id } = await world.startAlone([
    {
      id: 'each',
      type: 'repeat',
      maxIterations: 5,
      forEach: { items: [clone(1), clone(2), clone(3)], skip: 1 },
      steps: [remove(entry)],
    },
  ]);
  expect(await world.finished(id)).toMatchObject({ status: 'success' });
  expect(asked()).toMatchObject([
    { input: { machine: clone(2) } },
    { input: { machine: clone(3) } },
  ]);
  expect((await world.results(id)).at(-1)?.output).toMatchObject({
    iterations: 2,
    mode: 'forEach',
  });
});

it('does nothing when a list has more entries than the step allows', async () => {
  const { id } = await world.startAlone([
    {
      id: 'each',
      type: 'repeat',
      maxIterations: 1,
      forEach: { items: [clone(1), clone(2)] },
      steps: [remove(machine)],
    },
  ]);
  expect((await world.finished(id)).error).toMatch(/Nothing was done/);
  expect(world.act).not.toHaveBeenCalled();
});

it('never sends a step again that may have been done', async () => {
  world.act.mockRejectedValue(
    new TargetOperationError('It may have been done.', 'uncertain'),
  );
  const { id } = await world.start([
    remove(machine, { onFailure: 'continue' }),
    { id: 'back', type: 'ref', target: 'remove', maxJumps: 3 },
  ]);
  expect(await world.finished(id)).toMatchObject({
    status: 'failed',
    error:
      'Step "remove" may already have been done, so Rebroid does not do it again.',
  });
  expect(world.act).toHaveBeenCalledTimes(1);
});

it('does not delete again at the end what may be deleted already', async () => {
  world.act.mockImplementation(async ({ uses }) => {
    if (uses === 'rebroid.vm.createFromTemplate') return made(1);
    throw new TargetOperationError('The answer was lost.', 'uncertain');
  });
  const { id } = await world.startAlone([
    create,
    always({
      id: 'twice',
      type: 'repeat',
      count: 2,
      maxIterations: 2,
      steps: [remove(createdMachine)],
    }),
  ]);
  expect(await world.finished(id)).toMatchObject({ status: 'failed' });
  expect(asked()).toHaveLength(2);
});

it('says of a change that took too long that it may still be done', async () => {
  world.act.mockImplementation(
    (_, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason as Error));
      }),
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const { id } = await world.startAlone([
      remove(machine, { timeoutMs: 5_000 }),
    ]);
    while (!world.act.mock.calls.length)
      await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(5_000);
    while ((await world.results(id)).length === 0)
      await new Promise((resolve) => setImmediate(resolve));
    // The end of the run still waits for the answer, which never comes.
    expect((await world.runs.findById(id))?.status).toBe('running');
    await vi.advanceTimersByTimeAsync(120_000);
    expect((await world.finished(id)).error).toBe(
      'The step took longer than 5 seconds. It may still be done, so Rebroid does not repeat it.',
    );
    expect((await world.results(id))[0].output).toMatchObject({
      commandOutcome: 'uncertain',
    });
  } finally {
    vi.useRealTimers();
  }
});

it('lets a webhook lose only what its workflow names or its run created', async () => {
  world.act.mockImplementation(async ({ uses }) =>
    uses === 'rebroid.vm.list'
      ? { ...done, outputs: { first: clone(3) } }
      : made(1),
  );
  const listed = {
    $ref: { source: 'stepOutput', stepId: 'list', outputKey: 'first' },
  };
  const entry = {
    $ref: { source: 'stepOutput', stepId: 'each', outputKey: 'item' },
  };
  const run = async (steps: AutomationDefinitionStep[]) =>
    world.finished(
      (await world.startAlone(steps, AutomationRunTrigger.Webhook)).id,
    );
  const list = step('rebroid.vm.list', { id: 'list' });
  expect(await run([list, remove(listed)])).toMatchObject({
    status: 'failed',
    error: expect.stringContaining('a webhook started the run'),
  });
  expect(asked()).toHaveLength(1);
  expect(
    await run([
      create,
      remove(createdMachine),
      remove(clone(2)),
      {
        id: 'each',
        type: 'repeat',
        maxIterations: 1,
        forEach: { items: [clone(3)] },
        steps: [remove(entry)],
      },
    ]),
  ).toMatchObject({ status: 'success' });
});

it('tells web for whom it asks', async () => {
  const workflow = world.edit([step('rebroid.vm.list', { id: 'list' })], null);
  workflow.changedByAssistants = 'codex';
  const { id } = await world.runner.enqueue(
    workflow,
    AutomationRunTrigger.Api,
    { apiGrant: { apiTokenId: 'token' } },
  );
  await world.finished(id);
  expect(world.act.mock.calls[0][0].origin).toEqual({
    trigger: 'api',
    apiTokenId: 'token',
    assistant: 'codex',
  });
  expect(world.authorization.assertAllowed).toHaveBeenCalledWith(
    'owner',
    expect.anything(),
    null,
    expect.objectContaining({ assistant: 'codex' }),
    expect.anything(),
  );
});

it('sends a secret to web and shows it nowhere', async () => {
  world.act.mockRejectedValue(
    new TargetOperationError('Password hunter2 is too short.', 'failed', {
      data: { password: 'hunter2' },
    }),
  );
  const workflow = world.edit(
    [
      step('rebroid.user.setPassword', {
        id: 'password',
        with: { password: { $input: 'password' } },
      }),
    ],
    null,
    [{ key: 'password', type: 'secret', required: true }],
  );
  const { id } = await world.runner.enqueue(
    workflow,
    AutomationRunTrigger.Manual,
    { inputs: { password: 'hunter2' } },
  );
  const run = await world.finished(id);
  expect(asked()[0].input).toEqual({ password: 'hunter2' });
  expect(JSON.stringify([run, await world.results(id)])).not.toContain(
    'hunter2',
  );
});

it('shows what a step is at, and what its run left behind', async () => {
  world.act.mockImplementationOnce(async (_, { onProgress }) => {
    onProgress({ progress: 40, note: 'Copying the disk.' });
    return made(1);
  });
  const { id } = await world.startAlone([create, fail]);
  await world.finished(id);
  const shown = async () =>
    new AutomationsDtoMapper({} as never).run(
      (await world.runs.findById(id)) as never,
    );
  expect(await shown()).toMatchObject({
    created: [{ stepId: 'create', ref: clone(1), state: 'left-behind' }],
  });
  const events = await world.db.query<{ payload: string }[]>(
    "SELECT * FROM automation_run_events WHERE runId = ? AND type = 'step.progress'",
    [id],
  );
  expect(events).toHaveLength(1);
  expect(JSON.stringify(events)).toContain('Copying the disk.');
});

it('reports nothing more of a step that has ended, and still keeps what it created', async () => {
  let goOn!: () => void;
  world.act.mockImplementationOnce(
    (_, { onProgress }) =>
      new Promise((resolve) => {
        goOn = () => {
          onProgress({ progress: 90 });
          resolve(made(1));
        };
      }),
  );
  const { id } = await world.startAlone([
    { ...create, timeoutMs: 50, onTimeout: 'continue' } as never,
    wait(),
  ]);
  await vi.waitFor(async () => expect(await world.results(id)).toHaveLength(2));
  goOn();
  expect(await world.finished(id)).toMatchObject({ status: 'success' });
  expect(await storedCreated(id)).toMatchObject([{ ref: clone(1) }]);
  const events = await world.db.query<{ type: string }[]>(
    "SELECT type FROM automation_run_events WHERE runId = ? AND stepId = 'create' ORDER BY sequence",
    [id],
  );
  expect(events.map(({ type }) => type)).toEqual([
    'step.started',
    'step.failed',
  ]);
});

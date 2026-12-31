import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { AutomationDefinitionStep } from '@rebroid/core/automation/definition';
import type { AutomationRunTrigger } from '../../automations/entities/automation-run.entity';
import { AutomationAuthorizationError } from '../../automations/runner/automation-run-authorization.service';
import type { AutomationRunTargetOptions } from '../../automations/runner/automation-runner-options';
import { AutomationsDtoMapper } from '../../automations/services/automations-dto-mapper.service';
import {
  machine,
  openVirtualMachineRunWorld,
  step,
} from '../../automations/testing/virtual-machine-run-world';
import {
  outputFrame,
  randomContainerId,
} from '../../docker/testing/fake-container-engine';
import { onContainer, openContainerTarget } from './testing/container-target';

const adminsOnly =
  'Only administrators can use workflows for Docker containers.';
const refuse = () => {
  throw new AutomationAuthorizationError(
    adminsOnly,
    'request',
    'authorization_rejected',
    403,
  );
};
const command = (fields: Record<string, unknown> = {}) =>
  step('container.exec', {
    with: { command: ['backup', '--all'], ...fields },
  } as never);
const condition: AutomationDefinitionStep = {
  id: 'check',
  type: 'condition',
  condition: {
    groups: [
      {
        conditions: [
          {
            value: { source: 'runContext', key: 'target.name' },
            operator: 'equals',
            compare: { source: 'literal', value: 'db' },
          },
        ],
      },
    ],
  },
  then: [],
};

const replaced = 'The container was recreated or renamed after it was chosen.';
const protectedText =
  'This container belongs to Rebroid, so workflows cannot use it.';
const dockerOff =
  'Docker is turned off or not available, so containers cannot run workflows.';

describe('a workflow run on a container', () => {
  let world: Awaited<ReturnType<typeof openVirtualMachineRunWorld>>;
  let engine: Awaited<ReturnType<typeof openContainerTarget>>;
  let db: string;

  /** Lets web allow the first requests. The later ones find what `next` did. */
  const allowThen = (allowed: number, next: () => void) => {
    let asked = 0;
    world.authorization.assertAllowed.mockImplementation(async () => {
      asked += 1;
      if (asked > allowed) next();
      return { canUseInternet: false };
    });
  };
  const start = (
    steps: AutomationDefinitionStep[],
    options: AutomationRunTargetOptions = onContainer('db'),
    trigger = 'manual' as AutomationRunTrigger,
  ) => world.runner.enqueue(world.edit(steps, 'docker'), trigger, options);
  const finish = async (steps: AutomationDefinitionStep[]) =>
    world.finished((await start(steps)).id);
  /** The last word of every request that changes something. */
  const sent = () =>
    engine.changes().map((call) => call.split('?')[0].split('/').at(-1));

  beforeEach(async () => {
    world = await openVirtualMachineRunWorld();
    engine = await openContainerTarget(world.targets, world.features);
    db = engine.put({ name: 'db' }).Id;
  });

  afterEach(async () => {
    world.runner.onModuleDestroy();
    await world.db.destroy();
    engine.close();
  });

  it('runs its steps on the container it was bound to', async () => {
    engine.program.prints = [outputFrame('stdout', 'done\n')];
    const queued = await start([
      step('machine.start'),
      condition,
      command({ command: ['sh', '-c', 'echo "$HOME"; ls'] }),
      step('machine.restart'),
      step('machine.waitForState', { with: { state: 'running' } }),
      step('machine.shutdown'),
      step('machine.waitForState', {
        id: 'off',
        with: { state: 'shut-off' },
      }),
    ]);
    expect(queued).toMatchObject({
      targetKind: 'container',
      targetHostId: 'container-engine',
      targetDeviceId: 'db',
      targetAttachmentId: db,
    });
    const run = await world.finished(queued.id);

    expect(run).toMatchObject({
      status: 'success',
      targetAttachmentId: db,
    });
    expect(engine.changes()).toEqual([
      `POST /containers/${db}/exec`,
      'POST /exec/exec1/start',
      `POST /containers/${db}/restart`,
      `POST /containers/${db}/stop`,
    ]);
    expect(engine.commands).toMatchObject([
      { Cmd: ['sh', '-c', 'echo "$HOME"; ls'], Privileged: false },
    ]);
    const outputs = (await world.results(queued.id)).map(
      ({ output }) => output,
    );
    expect(outputs.slice(0, 3)).toMatchObject([
      { alreadyRunning: true },
      { matched: true },
      {
        exitCode: 0,
        stdout: 'done\n',
        stderr: '',
        outputTruncated: false,
        outputIsText: true,
        commandOutcome: 'succeeded',
      },
    ]);
  });

  it('says whether a stop had anything to stop', async () => {
    const { id } = await finish([
      step('machine.shutdown', { id: 'first' }),
      step('machine.shutdown', { id: 'second' }),
      step('machine.forceOff', { id: 'third' }),
    ]);
    expect(
      (await world.results(id)).map(({ output }) => output?.summary),
    ).toEqual([
      'Turned the machine off.',
      'The machine is already off.',
      'The machine is already off.',
    ]);
  });

  it('answers with the container, not as a host or an attachment', async () => {
    const run = await finish([step('machine.start')]);
    const answer = new AutomationsDtoMapper({} as never).run(run);
    expect(answer).toMatchObject({
      targetKind: 'container',
      targetDeviceId: 'db',
      targetContainerId: db,
    });
    expect(answer).not.toHaveProperty('targetHostId');
    expect(answer).not.toHaveProperty('targetAttachmentId');
  });

  it('asks web about the account first, before every step and after a command', async () => {
    await finish([condition, step('machine.start'), command()]);
    const asked = world.authorization.assertAllowed.mock.calls as unknown as [
      string,
      unknown,
      unknown,
      { command?: string },
    ][];
    expect(asked.map(([, , , request]) => request.command)).toEqual([
      undefined, // admission
      undefined, // preparation
      undefined, // the condition
      'machine.start',
      undefined, // when the start has its turn
      'container.exec',
      'container.exec', // before its output is kept
      undefined, // the end
    ]);
    expect(asked[0][0]).toBe('owner');
    expect(asked[1][2]).toEqual({ kind: 'container', name: 'db', id: db });
  });

  it('refuses an account that is no administrator before it looks for the container', async () => {
    world.authorization.assertAllowed.mockImplementation(async () => refuse());
    for (const name of ['db', 'unknown'])
      await expect(
        start([step('machine.start')], onContainer(name)),
      ).rejects.toThrow(
        'The owner of this workflow may not run it on containers. Only administrators can.',
      );
    expect(engine.calls).toEqual([]);
  });

  it.each([
    ['the next step', [step('machine.shutdown')], 2],
    ['a step that only decides', [condition], 2],
    ['a wait', [step('machine.waitForState')], 2],
    ['the end of the run', [step('debug.log', { with: { message: 'x' } })], 3],
  ])('refuses %s once the rights are lost', async (_, steps, allowed) => {
    allowThen(allowed, refuse);
    expect(await finish(steps)).toMatchObject({
      status: 'failed',
      error: adminsOnly,
    });
    expect(engine.changes()).toEqual([]);
  });

  it('changes nothing for an account that lost its rights while the change waited', async () => {
    let release = () => undefined as void;
    const prune = engine.engine.mutate(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const { id } = await start([step('machine.shutdown')]);
    // Admission, preparation and the step.
    while (world.authorization.assertAllowed.mock.calls.length < 3)
      await new Promise((resolve) => setImmediate(resolve));
    world.authorization.assertAllowed.mockImplementation(async () => refuse());
    release();
    await prune;
    expect(await world.finished(id)).toMatchObject({
      status: 'failed',
      error: adminsOnly,
    });
    expect(engine.changes()).toEqual([]);
  });

  it.each([
    ['lost its rights', refuse],
    [
      'cannot be checked',
      () => {
        throw new Error('web is away');
      },
    ],
  ])(
    'says how a command ended and keeps no output when its account %s',
    async (_case, next) => {
      engine.program.prints = [outputFrame('stdout', 'secret')];
      allowThen(3, next);
      const run = await finish([command()]);
      expect(run.status).toBe('failed');
      expect(sent()).toEqual(['exec', 'start']);
      expect(await world.results(run.id)).toMatchObject([
        {
          status: 'failed',
          output: { exitCode: 0, commandOutcome: 'failed' },
          error:
            'The command ended with exit code 0. Its output was not saved, because Rebroid could not confirm that the account may still use containers.',
        },
      ]);
      expect(JSON.stringify(await world.results(run.id))).not.toContain(
        'secret',
      );
    },
  );

  it.each<[string, () => unknown, string]>([
    [
      'one of Rebroid',
      () => engine.put({ name: 'db', labels: { 'com.rebroid.role': 'x' } }),
      protectedText,
    ],
    [
      'gone',
      () => engine.containers.splice(0),
      'There is no container with this name.',
    ],
    [
      'on an engine that is silent',
      () => engine.close(),
      'The container engine does not answer.',
    ],
    ['turned off', () => world.off.add('feature.docker'), dockerOff],
    [
      'another one than was picked',
      () => engine.put({ name: 'db', id: randomContainerId() }),
      replaced,
    ],
  ])('queues no run when the container is %s', async (_, change, message) => {
    change();
    await expect(
      start([step('machine.start')], onContainer('db', db)),
    ).rejects.toThrow(message);
    expect(await world.runs.listAllActive()).toEqual([]);
    expect(engine.changes()).toEqual([]);
  });

  describe.each([
    ['while the run is prepared', 1],
    ['right before a step', 2],
  ])('%s', (_, allowed) => {
    it.each<[string, () => unknown, string]>([
      [
        'recreated',
        () => engine.put({ name: 'db', id: randomContainerId() }),
        replaced,
      ],
      [
        'renamed, with another one in its place',
        () => {
          engine.containers[0].Name = '/db-old';
          engine.put({ name: 'db', id: randomContainerId() });
        },
        replaced,
      ],
      [
        'joined to Rebroid',
        () => {
          engine.put({
            name: 'own',
            id: randomContainerId(),
            labels: { 'com.rebroid.role': 'x' },
          });
          engine.containers[0].HostConfig.NetworkMode = 'container:own';
        },
        protectedText,
      ],
      ['without Docker', () => world.off.add('feature.docker'), dockerOff],
    ])('leaves a container alone that is %s', async (_case, change, error) => {
      allowThen(allowed, change);
      expect(await finish([step('machine.shutdown')])).toMatchObject({
        status: 'failed',
        error,
      });
      expect(engine.changes()).toEqual([]);
    });
  });

  it('says that a change may have run when its answer is lost, and sends it once', async () => {
    engine.on(/stop$/, (request) => request.socket.destroy());
    const run = await finish([
      step('machine.shutdown'),
      step('machine.forceOff'),
    ]);
    expect(run).toMatchObject({
      status: 'failed',
      error:
        'The shutdown may have run: the answer of the container engine was lost. Rebroid does not repeat it.',
    });
    expect(await world.results(run.id)).toMatchObject([
      { status: 'failed', output: { commandOutcome: 'uncertain' } },
    ]);
    expect(sent()).toEqual(['stop']);
    expect(engine.activity.mock.calls).toMatchObject([
      [{ action: 'stop', outcome: 'uncertain' }],
    ]);
  });

  it('fails a command by its exit code and keeps its output', async () => {
    engine.program.exitCode = 3;
    engine.program.prints = [outputFrame('stderr', 'no space left')];
    const run = await finish([command()]);
    expect(run).toMatchObject({
      status: 'failed',
      error: 'The command ended with exit code 3.',
    });
    expect(await world.results(run.id)).toMatchObject([
      {
        status: 'failed',
        output: {
          exitCode: 3,
          stderr: 'no space left',
          commandOutcome: 'failed',
        },
      },
    ]);
  });

  it('takes the timeout path when a command does not end in time', async () => {
    engine.program.ends = false;
    const { id } = await start([
      step('container.exec', {
        with: { command: ['sleep', '60'], timeoutMs: 1_000 },
        onTimeout: { steps: [step('machine.forceOff')] },
      } as never),
    ]);
    expect(await world.finished(id)).toMatchObject({
      status: 'success',
    });
    expect(await world.results(id)).toMatchObject([
      {
        error:
          'The command timed out after 1 s. It may still be running in the container.',
        output: { commandOutcome: 'uncertain' },
      },
      { status: 'success' },
    ]);
    expect(sent()).toEqual(['exec', 'start', 'kill']);
  });

  it.each([
    [
      'command',
      command({ timeoutMs: 60_000 }),
      'The command timed out after 0.2 s. It may still be running in the container.',
      ['exec', 'start'],
    ],
    [
      'stop',
      step('machine.shutdown'),
      'The shutdown may have run: the step timed out after 0.2 s, before the container engine answered. Rebroid does not repeat it.',
      ['stop'],
    ],
  ])(
    'says what goes on when the time limit of the step ends a %s',
    async (_case, slow, error, requests) => {
      engine.program.ends = false;
      engine.on(/stop$/, () => undefined);
      const run = await finish([
        { ...slow, timeoutMs: 200 } as AutomationDefinitionStep,
      ]);
      expect(run).toMatchObject({ status: 'failed', error });
      expect(await world.results(run.id)).toMatchObject([
        { output: { summary: error, commandOutcome: 'uncertain' } },
      ]);
      expect(sent()).toEqual(requests);
    },
  );

  it('does not say that a change may have run that was never sent', async () => {
    let release = () => undefined as void;
    const prune = engine.engine.mutate(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    expect(
      await finish([
        {
          ...step('machine.shutdown'),
          timeoutMs: 200,
        } as AutomationDefinitionStep,
      ]),
    ).toMatchObject({ error: 'Step timed out after 200ms.' });
    release();
    await prune;
    expect(engine.changes()).toEqual([]);
  });

  it('forces a container off whose shutdown takes longer than its step', async () => {
    engine.on(/stop$/, () => undefined);
    const { id } = await start([
      {
        ...step('machine.shutdown'),
        timeoutMs: 200,
        onTimeout: { steps: [step('machine.forceOff')] },
      } as AutomationDefinitionStep,
    ]);
    expect(await world.finished(id)).toMatchObject({ status: 'success' });
    expect(sent()).toEqual(['stop', 'kill']);
  });

  it('stops waiting for a command when the run is canceled', async () => {
    engine.program.ends = false;
    const { id } = await start([command(), step('machine.shutdown')]);
    while (!sent().includes('start'))
      await new Promise((resolve) => setImmediate(resolve));
    await expect(world.runner.cancel('owner', id)).resolves.toMatchObject({
      status: 'canceled',
    });
    expect(sent()).toEqual(['exec', 'start']);
    expect(engine.activity.mock.calls).toMatchObject([
      [{ action: 'exec', outcome: 'uncertain' }],
    ]);
    expect(await finish([step('machine.shutdown')])).toMatchObject({
      status: 'success',
    });
  });

  it('gives a container to one run at a time, whoever started it', async () => {
    engine.program.ends = false;
    const { id } = await start([command()]);
    await expect(
      start(
        [step('machine.start')],
        onContainer('db'),
        'schedule' as AutomationRunTrigger,
      ),
    ).rejects.toMatchObject({
      response: {
        code: 'workflow_machine_busy',
        message: 'An automation run is already active for this container.',
      },
    });
    await world.runner.cancel('owner', id);
  });

  it('does not confuse a container with a machine that has its name as an id', async () => {
    engine.put({ name: machine.uuid });
    engine.program.ends = false;
    const { id } = await start([command()], onContainer(machine.uuid));
    const onMachine = await world.start([step('machine.start')]);
    expect(await world.finished(onMachine.id)).toMatchObject({
      status: 'success',
      targetKind: 'virtual-machine',
    });
    await world.runner.cancel('owner', id);
  });

  it('reports what it did to the container, and never the command or its output', async () => {
    engine.program.prints = [outputFrame('stdout', 'printed')];
    engine.program.exitCode = 2;
    const run = await finish([
      step('machine.start'),
      step('machine.restart'),
      command(),
    ]);
    const about = {
      containerId: db,
      containerName: 'db',
      userId: 'owner',
      workflowName: 'Nightly',
      runId: run.id,
      at: expect.any(String) as string,
    };
    // It already ran, so the start changed nothing.
    expect(engine.activity.mock.calls).toEqual([
      [{ ...about, action: 'restart', outcome: 'succeeded' }],
      [{ ...about, action: 'exec', outcome: 'failed', exitCode: 2 }],
    ]);
  });

  it('pauses, reads the state, and goes on', async () => {
    engine.log.push(
      outputFrame('stdout', '2026-01-02T03:04:05.000000000Z ready\n'),
    );
    const run = await finish([
      step('machine.pause'),
      step('machine.readState'),
      step('machine.resume'),
      step('machine.resume', { id: 'again' }),
      step('container.readLogs', { with: { lines: 5 } } as never),
    ]);
    expect(run).toMatchObject({ status: 'success' });
    expect(sent()).toEqual(['pause', 'unpause']);
    expect(
      (await world.results(run.id)).map(({ output }) => output),
    ).toMatchObject([
      { alreadyPaused: false },
      { state: 'paused', health: '' },
      { alreadyRunning: false },
      { alreadyRunning: true },
      { log: 'ready', lineCount: 1 },
    ]);
    expect(engine.activity.mock.calls.map(([{ action }]) => action)).toEqual([
      'pause',
      'unpause',
    ]);
  });

  it('fails to pause a container that is off', async () => {
    engine.put({ name: 'db', state: { Status: 'exited', Running: false } });
    expect(await finish([step('machine.pause')])).toMatchObject({
      status: 'failed',
    });
    expect(engine.changes()).toEqual([]);
  });

  it('refuses steps for a device or a guest agent', async () => {
    for (const refused of [
      step('android.pressHome'),
      step('machine.waitForState', { with: { state: 'guest-agent' } }),
      step('machine.reset'),
    ])
      await expect(start([refused])).rejects.toThrow(
        'This workflow cannot run on a Docker container because of its steps',
      );
  });

  describe('requested from outside', () => {
    const request = {
      ownerUserId: 'owner',
      target: { kind: 'container', name: 'db' },
    } as const;
    const shortcut = () =>
      world.request.run('owner', 'workflow', {
        ...request,
        shortcutInvocation: {
          shortcutId: 'shortcut',
          shortcutRevision: 1,
          invocationKey: 'key',
        },
      });

    it('runs for an API token, which is named each time web is asked', async () => {
      world.edit([step('machine.shutdown')], 'docker');
      const { id } = await world.request.run('owner', 'workflow', request, {
        apiTokenId: 'token',
      });
      expect(await world.finished(id)).toMatchObject({ status: 'success' });
    });

    it('runs for the shortcut of an administrator, once for its key', async () => {
      world.edit([step('machine.shutdown')], 'docker');
      const { id } = await shortcut();
      expect(await world.finished(id)).toMatchObject({ status: 'success' });
      await expect(shortcut()).resolves.toMatchObject({ id });
      expect(sent()).toEqual(['stop']);
    });

    it('refuses the shortcut of an account that is no administrator', async () => {
      world.edit([step('machine.shutdown')], 'docker');
      world.authorization.assertAllowed.mockImplementation(async () =>
        refuse(),
      );
      await expect(shortcut()).rejects.toThrow('Only administrators can.');
      expect(engine.calls).toEqual([]);
    });
  });
});

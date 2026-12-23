import type { AutomationDefinitionStep } from '@rebroid/core/automation/definition';
import {
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../../automations/entities/automation-run.entity';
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
    trigger = AutomationRunTrigger.Manual,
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
    jest.restoreAllMocks();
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
      status: AutomationRunStatus.Success,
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
      status: AutomationRunStatus.Failed,
      error: adminsOnly,
    });
    expect(engine.changes()).toEqual([]);
  });

  it('keeps no output of a command whose account lost its rights meanwhile', async () => {
    engine.program.prints = [outputFrame('stdout', 'secret')];
    allowThen(3, refuse);
    const run = await finish([command()]);
    expect(run.status).toBe(AutomationRunStatus.Failed);
    expect(sent()).toEqual(['exec', 'start']);
    expect(await world.results(run.id)).toMatchObject([
      { status: 'failed', output: null, error: adminsOnly },
    ]);
  });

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
        status: AutomationRunStatus.Failed,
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
      status: AutomationRunStatus.Failed,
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
      status: AutomationRunStatus.Failed,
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
      status: AutomationRunStatus.Success,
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

  it('stops waiting for a command when the run is canceled', async () => {
    engine.program.ends = false;
    const { id } = await start([command(), step('machine.shutdown')]);
    while (!sent().includes('start'))
      await new Promise((resolve) => setImmediate(resolve));
    await expect(world.runner.cancel('owner', id)).resolves.toMatchObject({
      status: AutomationRunStatus.Canceled,
    });
    expect(sent()).toEqual(['exec', 'start']);
    expect(engine.activity.mock.calls).toMatchObject([
      [{ action: 'exec', outcome: 'uncertain' }],
    ]);
    expect(await finish([step('machine.shutdown')])).toMatchObject({
      status: AutomationRunStatus.Success,
    });
  });

  it('gives a container to one run at a time, whoever started it', async () => {
    engine.program.ends = false;
    const { id } = await start([command()]);
    await expect(
      start(
        [step('machine.start')],
        onContainer('db'),
        AutomationRunTrigger.Schedule,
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
      status: AutomationRunStatus.Success,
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

  it('refuses steps for a device or a guest agent', async () => {
    for (const refused of [
      step('android.pressHome'),
      step('machine.waitForState', { with: { state: 'guest-agent' } }),
    ])
      await expect(start([refused])).rejects.toThrow(
        'This workflow cannot run on a container because of its steps',
      );
  });

  it('is not for the API or for shortcuts', async () => {
    const request = {
      ownerUserId: 'owner',
      target: { kind: 'container', name: 'db' },
    } as const;
    await expect(
      world.request.run('owner', 'workflow', request, {
        apiTokenId: 'token',
      } as never),
    ).rejects.toThrow('API runs cannot use a container. Choose a device.');
    await expect(
      world.request.run('owner', 'workflow', {
        ...request,
        shortcutInvocation: {} as never,
      }),
    ).rejects.toThrow('Shortcuts cannot use a container. Choose a device.');
    expect(engine.calls).toEqual([]);
  });
});

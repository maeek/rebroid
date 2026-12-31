import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { AutomationDefinitionStep } from '@rebroid/core/automation/definition';
import type { AutomationRunTrigger } from '../../automations/entities/automation-run.entity';
import { AutomationAuthorizationError } from '../../automations/runner/automation-run-authorization.service';
import type { AutomationRunTargetOptions } from '../../automations/runner/automation-runner-options';
import {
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

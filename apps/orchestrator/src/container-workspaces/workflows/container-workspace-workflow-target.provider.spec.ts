import { Logger } from '@nestjs/common';
import { StepTimeLimitError } from '../../workflow-targets/contracts/machine-ports';
import type {
  PreparedTarget,
  TargetAdapters,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { WorkflowTargets } from '../../workflow-targets/workflow-targets';
import {
  openStreamWorld,
  type StreamWorld,
} from '../streams/testing/stream-world';
import { alice } from '../testing/workspace-world';
import { lookIntervalMs } from './container-workspace-state-wait';
import { registerWorkspaceTarget } from './testing/workspace-target';

const png = Buffer.alloc(24);
png.write('89504e470d0a1a0a', 'hex');
png.writeUInt32BE(1280, 16);
png.writeUInt32BE(720, 20);

const lost =
  'The container workspace was deleted, or it no longer belongs to the owner of this workflow.';

let w: StreamWorld;
let targets: WorkflowTargets;
const authorize = jest.fn();

beforeEach(async () => {
  Logger.overrideLogger(false);
  authorize.mockReset().mockResolvedValue({ canUseInternet: false });
  w = await openStreamWorld();
  targets = new WorkflowTargets();
  registerWorkspaceTarget(targets, w);
});
afterEach(() => w.close());

const provider = () => targets.providerOf('container-workspace');
const request = (id: string, ownerUserId = 'alice') => ({
  target: { kind: 'container-workspace' as const, id },
  ownerUserId,
  definition: { spec: { steps: [] } } as never,
  needsOf: () => [],
});
const admit = (id: string, ownerUserId?: string, unattended?: boolean) =>
  provider().admit({ ...request(id, ownerUserId), unattended });
const prepare = (id: string, ownerUserId?: string) =>
  provider().prepare({
    ...request(id, ownerUserId),
    runId: 'run-1',
    workflowName: 'Nightly',
    authorization: {
      authorize,
      assertWebhookGrant: () => Promise.resolve(),
      revocable: false,
    },
    signal: new AbortController().signal,
    admitWork: (operation) => operation(),
  });
/** Runs one operation as the engine does for a step. */
const use = <T>(
  target: PreparedTarget,
  operation: (adapters: TargetAdapters) => Promise<T>,
) => target.use(target.grant, undefined, operation);
const stateOf = async (id: string) =>
  (await w.workspaces.workspaces.get(alice, id)).state;
const showScreen = async (id: string) =>
  w.relay.screens.set((await w.workspaces.rows.find(id))!.address, png);

describe('whose workspace', () => {
  it('takes the workspace of the owner of the workflow, also a stopped one', async () => {
    const id = await w.workspaces.addStopped();
    await expect(
      provider().find!(request(id).target, 'alice'),
    ).resolves.toEqual({ offer: 'container-workspace' });
    await expect(admit(id)).resolves.toEqual({
      targetKind: 'container-workspace',
      targetHostId: 'container-workspaces',
    });
  });

  it.each(['bob', 'admin'])('does not find it for %s', async (account) => {
    const id = await w.workspaces.addStopped();
    await expect(
      provider().find!(request(id).target, account),
    ).rejects.toMatchObject({ status: 404 });
    await expect(admit(id, account)).rejects.toMatchObject({ status: 404 });
    await expect(prepare(id, account)).rejects.toMatchObject({ status: 404 });
    await expect(admit(id, account, true)).rejects.toThrow(lost);
    expect(authorize).not.toHaveBeenCalled();
  });

  it('refuses while container workspaces are turned off, also in the middle of a run', async () => {
    const id = await w.start();
    const target = await prepare(id);
    w.workspaces.setFeature('feature.container-workspaces', false);
    await expect(admit(id)).rejects.toMatchObject({
      response: { code: 'feature_disabled' },
    });
    await expect(
      use(target, ({ power }) => power!.shutdown()),
    ).rejects.toMatchObject({ response: { code: 'feature_disabled' } });
    expect(() => target.conditionValues()).toThrow();
  });

  it('ends a run at the next step once the workspace is deleted', async () => {
    const id = await w.workspaces.addStopped();
    const target = await prepare(id);
    await w.workspaces.workspaces.remove(alice, id, { deleteHome: true });
    await w.workspaces.settled(id);
    await expect(
      use(target, ({ state }) => state!.read()),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('the idle time', () => {
  const minute = 60_000;
  const viewedAt = async (id: string) =>
    (await w.workspaces.rows.find(id))!.lastViewedAt!.getTime();

  beforeEach(() =>
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'],
    }),
  );
  afterEach(() => jest.useRealTimers());

  it('does not run out during a run that never uses the screen, and starts again after it', async () => {
    const id = await w.start();
    const target = await prepare(id);
    jest.advanceTimersByTime(90 * minute);
    await w.flush();
    expect(Date.now() - (await viewedAt(id))).toBeLessThan(minute);
    await w.workspaces.watch.check();
    expect(await stateOf(id)).toBe('running');

    await target.release?.();
    await w.flush();
    const released = await viewedAt(id);
    jest.advanceTimersByTime(90 * minute);
    await w.flush();
    expect(await viewedAt(id)).toBe(released);
  });

  it('is left alone by a run that is refused', async () => {
    const id = await w.start();
    const before = await viewedAt(id);
    authorize.mockRejectedValue(new Error('refused'));
    await expect(prepare(id)).rejects.toThrow('refused');
    jest.advanceTimersByTime(5 * minute);
    await w.flush();
    expect(await viewedAt(id)).toBe(before);
  });
});

describe('switching it', () => {
  it('starts it with the limit and the groups of its owner, and once', async () => {
    const id = await w.workspaces.addStopped();
    const target = await prepare(id);
    authorize.mockResolvedValue({ canUseInternet: false, maxOpenApps: 2 });
    await expect(use(target, ({ power }) => power!.start())).resolves.toEqual({
      alreadyRunning: false,
    });
    expect(authorize).toHaveBeenLastCalledWith(
      { operation: 'start' },
      undefined,
    );
    expect(await stateOf(id)).toBe('running');
    await expect(use(target, ({ power }) => power!.start())).resolves.toEqual({
      alreadyRunning: true,
    });
  });

  it('starts one whose template is for a group of its owner, and only then', async () => {
    const templateId = await w.workspaces.addTemplate({
      audience: 'groups',
      groupIds: ['staff'],
    });
    const id = await w.workspaces.addStopped(alice, { templateId });
    const target = await prepare(id);
    await expect(use(target, ({ power }) => power!.start())).rejects.toThrow();
    expect(await stateOf(id)).toBe('stopped');
    authorize.mockResolvedValue({ canUseInternet: false, groupIds: ['staff'] });
    await use(target, ({ power }) => power!.start());
    expect(await stateOf(id)).toBe('running');
  });

  it('does not start it over the limit of open machines', async () => {
    await w.start();
    const id = await w.workspaces.addStopped();
    const target = await prepare(id);
    authorize.mockResolvedValue({ canUseInternet: false, maxOpenApps: 1 });
    await expect(use(target, ({ power }) => power!.start())).rejects.toThrow();
    expect(await stateOf(id)).toBe('stopped');
  });

  it('does not start it when web no longer allows it', async () => {
    const id = await w.workspaces.addStopped();
    const target = await prepare(id);
    authorize.mockRejectedValue(new Error('rejected'));
    await expect(use(target, ({ power }) => power!.start())).rejects.toThrow(
      'rejected',
    );
    expect(await stateOf(id)).toBe('stopped');
  });

  it('says why a start failed', async () => {
    const id = await w.workspaces.addStopped();
    const target = await prepare(id);
    w.workspaces.images.failure = new Error('secret upstream detail');
    const failure = await use(target, ({ power }) => power!.start()).catch(
      (error: Error) => error,
    );
    expect(failure).toMatchObject({ outcome: 'failed' });
    expect((failure as Error).message).toMatch(/^The start failed: /);
    expect((failure as Error).message).not.toContain('secret');
  });

  it('leaves a start running when the time of the step is over, and says so', async () => {
    const id = await w.workspaces.addStopped();
    const target = await prepare(id);
    let goOn = () => {};
    w.workspaces.images.hold = new Promise((resolve) => (goOn = resolve));
    const step = new AbortController();
    const started = use(target, ({ power }) => power!.start(step.signal));
    const failure = expect(started).rejects.toMatchObject({
      outcome: 'uncertain',
      message:
        'The step timed out after 5 s, before the start was finished. The container goes on with it.',
    });
    await w.flush();
    step.abort(new StepTimeLimitError(5_000));
    await failure;
    goOn();
    expect(await w.workspaces.settled(id)).toBe(true);
    expect(await stateOf(id)).toBe('running');
  });

  it('stops and restarts it', async () => {
    const id = await w.start();
    const before = (await w.workspaces.rows.find(id))!.containerId;
    const target = await prepare(id);
    await expect(use(target, ({ power }) => power!.restart())).resolves.toBe(
      'restarted',
    );
    expect(await stateOf(id)).toBe('running');
    expect((await w.workspaces.rows.find(id))!.containerId).not.toBe(before);
    await expect(use(target, ({ power }) => power!.shutdown())).resolves.toBe(
      'off',
    );
    expect(await stateOf(id)).toBe('stopped');
    for (const stop of ['shutdown', 'forceOff'] as const)
      await expect(use(target, ({ power }) => power![stop]())).resolves.toBe(
        'already-off',
      );
    await expect(use(target, ({ state }) => state!.read())).resolves.toEqual({
      state: 'shut-off',
      health: null,
    });
  });

  it('cannot pause it, and has no snapshots or clipboard', async () => {
    const target = await prepare(await w.start());
    await expect(
      use(target, ({ power }) => power!.pause()),
    ).rejects.toMatchObject({ outcome: 'unsupported' });
    expect(target.adapters(target.grant)).not.toHaveProperty('snapshots');
    expect(target.adapters(target.grant)).not.toHaveProperty('clipboard');
  });
});

describe('its screen', () => {
  const holders = () =>
    Object.values(w.relay.writes.at(-1)?.tokens ?? {}).filter(
      ({ holdsInput }) => holdsInput,
    ).length;

  it('is held from the first step that uses it until the run ends', async () => {
    const id = await w.start();
    await showScreen(id);
    const target = await prepare(id);
    await use(target, ({ state }) => state!.read());
    expect(holders()).toBe(0);
    await use(target, ({ screen }) => screen!.capture());
    expect(holders()).toBe(1);
    await use(target, ({ pointer }) => pointer!.tap(10, 10));
    expect(w.relay.inputs).not.toHaveLength(0);
    expect(holders()).toBe(1);
    await target.release?.();
    expect(holders()).toBe(0);
  });

  it('is held again after the run restarted the workspace', async () => {
    const id = await w.start();
    await showScreen(id);
    const target = await prepare(id);
    await use(target, ({ pointer }) => pointer!.tap(10, 10));
    await use(target, ({ power }) => power!.restart());
    await showScreen(id);
    await use(target, ({ pointer }) => pointer!.tap(10, 10));
    expect(holders()).toBe(1);
    await target.release?.();
  });

  it('cannot be used while the workspace is off', async () => {
    const target = await prepare(await w.workspaces.addStopped());
    await expect(
      use(target, ({ pointer }) => pointer!.tap(10, 10)),
    ).rejects.toMatchObject({ outcome: 'failed' });
    expect(w.relay.inputs).toEqual([]);
  });
});

describe('waiting for a state', () => {
  it('ends as soon as the workspace is told to be off', async () => {
    const id = await w.start();
    const target = await prepare(id);
    const waited = use(target, ({ state }) =>
      state!.waitFor('shut-off', { timeoutMs: lookIntervalMs / 2 }),
    );
    await w.flush();
    await w.workspaces.workspaces.stop(alice, id);
    await expect(waited).resolves.toBeUndefined();
  });

  it('times out, and refuses a state that a workspace does not have', async () => {
    const target = await prepare(await w.workspaces.addStopped());
    await expect(
      use(target, ({ state }) => state!.waitFor('running', { timeoutMs: 20 })),
    ).rejects.toMatchObject({
      message: 'Timed out waiting for the container to run.',
      timedOut: true,
    });
    await expect(
      use(target, ({ state }) => state!.waitFor('healthy', { timeoutMs: 20 })),
    ).rejects.toMatchObject({ outcome: 'unsupported' });
  });
});

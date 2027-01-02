import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type Mock,
} from 'vitest';
import { ConflictException } from '@nestjs/common';
import {
  type DefinitionDifference,
  LibvirtAdapterError,
  type LibvirtMachineSnapshotsPort,
  type MachineRef,
  type MachineSnapshot,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import type {
  PreparedTarget,
  TargetAdapters,
  TargetAuthorization,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { WorkflowTargets } from '../../workflow-targets/workflow-targets';
import { ConsoleAutomationState } from '../console/automation/console-automation-state';
import type {
  MachineActionJournal,
  MachineActionRecord,
} from '../lifecycle/machine-actions';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import { MachineSnapshotsService } from '../snapshots/machine-snapshots.service';
import { lookIntervalMs } from './machine-state-wait';
import { VirtualMachineWorkflowTargetProvider } from './virtual-machine-workflow-target.provider';
import { openZones } from '../../zones/testing/open-zones';

const [seedA, seedB] = seedHosts(['a', 'b']);
const connectionLost = new LibvirtAdapterError('ConnectionLost');
const minuteMs = 60_000;

describe('VirtualMachineWorkflowTargetProvider', () => {
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let fake: InMemoryLibvirt;
  let targets: WorkflowTargets;
  const recorded: MachineActionRecord[] = [];
  const journal: MachineActionJournal = {
    begin: (record) => {
      recorded.push(record);
      return { finish: () => undefined };
    },
  };
  const openDeviceLimit =
    vi.fn<(...args: unknown[]) => Promise<number | undefined>>();
  const authorize = vi.fn();
  const base: MachineSnapshot = {
    name: 'base',
    description: null,
    createdAtMs: 1,
    state: 'shutoff',
    parent: null,
    current: true,
    memory: 'none',
    disks: [],
  };
  /** What the host answers about snapshots. The in-memory libvirt has none. */
  const snapshotPort = {
    list: vi.fn<(...args: unknown[]) => Promise<MachineSnapshot[]>>(),
    create: vi.fn<(...args: unknown[]) => Promise<MachineSnapshot>>(),
    definitionChanges:
      vi.fn<(...args: unknown[]) => Promise<DefinitionDifference[]>>(),
    revert: vi.fn<(...args: unknown[]) => Promise<void>>(),
    delete: vi.fn<(...args: unknown[]) => Promise<void>>(),
  } satisfies LibvirtMachineSnapshotsPort;
  /** The leases that runs took on a console, newest last. */
  const leases: { release: Mock; end: () => void }[] = [];
  const acquire = vi.fn(async () => {
    let end = () => {};
    const ended = new Promise<'machine_stopped'>((resolve) => {
      end = () => resolve('machine_stopped');
    });
    const release = vi.fn(async () => undefined);
    leases.push({ release, end });
    return {
      runId: leases.length,
      ended,
      release,
      screenshot: async () => ({ png: Buffer.from('png') }),
    } as never;
  });
  let consoleState: ConsoleAutomationState;
  const authorization: TargetAuthorization = {
    authorize,
    assertWebhookGrant: () => Promise.resolve(),
    revocable: false,
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    recorded.length = 0;
    leases.length = 0;
    acquire.mockClear();
    consoleState = new ConsoleAutomationState();
    openDeviceLimit.mockReset().mockResolvedValue(undefined);
    authorize.mockReset().mockResolvedValue({ canUseInternet: false });
    snapshotPort.list.mockReset().mockResolvedValue([base]);
    snapshotPort.create.mockReset().mockResolvedValue(base);
    snapshotPort.definitionChanges.mockReset().mockResolvedValue([]);
    snapshotPort.revert.mockReset().mockResolvedValue(undefined);
    snapshotPort.delete.mockReset().mockResolvedValue(undefined);
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    world = await openLifecycleWorld(fake, journal);
    targets = new WorkflowTargets();
    new VirtualMachineWorkflowTargetProvider(
      targets,
      world.model,
      world.lifecycle,
      fake.insightsPort,
      { openDeviceLimit, groupsOf: async () => [] },
      {
        isEnabled: (key: string) => world.enabled.has(key),
        assertEnabled: (key: string) => {
          if (!world.enabled.has(key))
            throw new ConflictException(`${key} is off.`);
        },
      } as never,
      new MachineSnapshotsService(
        snapshotPort,
        world.lifecycle,
        world.model,
        world.claims,
      ),
      fake.consolePort,
      { acquire },
      consoleState,
      world.metadata,
      openZones(),
    );
  });

  afterEach(async () => {
    await world.flush();
    await world.close();
  });

  const definition = { spec: { steps: [] } } as never;
  const needsOf = () => [];
  const provider = () => targets.providerOf('virtual-machine');
  const admit = (
    ref: MachineRef,
    ownerUserId = 'alice',
    unattended?: boolean,
  ) =>
    provider().admit({
      target: { kind: 'virtual-machine', ...ref },
      ownerUserId,
      definition,
      needsOf,
      unattended,
    });
  const prepare = (
    ref: MachineRef,
    ownerUserId = 'alice',
    workflowName = 'Nightly',
  ) =>
    provider().prepare({
      target: { kind: 'virtual-machine', ...ref },
      ownerUserId,
      definition,
      needsOf,
      runId: 'run-1',
      workflowName,
      authorization,
      signal: new AbortController().signal,
      admitWork: (operation) => operation(),
    });
  /** Runs one operation as the engine does for a step. */
  const use = <T>(
    target: PreparedTarget,
    operation: (adapters: TargetAdapters) => Promise<T>,
    signal?: AbortSignal,
  ) => target.use(target.grant, signal, operation);
  const stateOf = async (ref: MachineRef) =>
    (await world.model.readFresh(ref)).machine.state;

  describe('whose machine', () => {
    it.each([
      ['of another account', machines.ci],
      [
        'that its host does not have',
        { hostId: 'a', uuid: 'a0000000-0000-4000-8000-0000000000ff' },
      ],
    ])('does not find a machine %s', async (_, ref) => {
      await expect(admit(ref)).rejects.toThrow('was not found');
      await expect(prepare(ref)).rejects.toThrow('was not found');
      expect(authorize).not.toHaveBeenCalled();
    });

    it('finds a machine for its owner only, by host and UUID in any case', async () => {
      const find = ({ hostId, uuid }: MachineRef, ownerUserId = 'alice') =>
        provider().find!(
          { kind: 'virtual-machine', hostId, uuid: uuid.toUpperCase() },
          ownerUserId,
        );
      await expect(find(machines.db)).resolves.toEqual({
        offer: 'virtual-machine',
      });
      await expect(find(machines.db, 'bob')).rejects.toThrow('was not found');
      await expect(find({ ...machines.db, hostId: 'b' })).rejects.toThrow(
        'was not found',
      );
    });
  });

  describe('asked by a schedule', () => {
    const tick = (ref: MachineRef = machines.db) => admit(ref, 'alice', true);

    it('says that its host is away, which a person may still run against', async () => {
      fake.drop('a');
      await expect(tick()).rejects.toThrow(
        'The host of the virtual machine is not connected.',
      );
      await expect(admit(machines.db)).resolves.toMatchObject({
        targetHostId: 'a',
      });
    });

    it('says that its host was removed, which leaves the machine without an owner', async () => {
      world.metadata.onModuleInit();
      fake.deleteHost('a');
      await vi.advanceTimersByTimeAsync(1_000);
      await world.flush();
      expect(world.model.ownerOf(machines.db)).toBeNull();
      await expect(tick()).rejects.toThrow(
        'The host of the virtual machine was removed from Rebroid.',
      );
      await expect(admit(machines.db)).rejects.toThrow('was not found');
      world.metadata.onModuleDestroy();
    });

    it('does not say that a host was removed before the hosts were read', async () => {
      vi.spyOn(world.hosts, 'list').mockReturnValue([]);
      vi.spyOn(world.hosts, 'isLoaded').mockReturnValue(false);
      await expect(tick()).rejects.toThrow(
        'The host of the virtual machine is not connected.',
      );
    });
  });

  it('gives the machine up when it has another owner, also between its steps', async () => {
    const target = await prepare(machines.web);
    expect(target.holdsDuring!('flow.wait')).toBe(true);
    const run = new AbortController().signal;
    await expect(target.confirm!(run)).resolves.toBeUndefined();

    await world.own(machines.web, 'bob');

    // The new owner may have renamed it.
    expect(() => target.conditionValues()).toThrow('was not found');
    await expect(target.confirm!(run)).rejects.toThrow('was not found');
  });

  it('gives conditions the name Rebroid shows for the machine', async () => {
    const target = await prepare(machines.web);
    expect(target.conditionValues().target).toEqual({
      id: machines.web.uuid,
      name: 'a-web',
      kind: 'virtual-machine',
    });
  });

  describe('power', () => {
    it('starts a machine for its owner, as their workflow run', async () => {
      const target = await prepare(machines.db);

      await expect(use(target, ({ power }) => power!.start())).resolves.toEqual(
        { alreadyRunning: false },
      );
      await expect(stateOf(machines.db)).resolves.toBe('running');
      expect(recorded).toMatchObject([
        {
          action: 'start',
          actor: {
            kind: 'user',
            userId: 'alice',
            workflow: { name: 'Nightly', runId: 'run-1' },
          },
        },
      ]);
    });

    it('pauses and resumes, and changes nothing when it is so already', async () => {
      const target = await prepare(machines.web);
      const pause = () => use(target, ({ power }) => power!.pause());
      const resume = () => use(target, ({ power }) => power!.resume());

      await expect(resume()).resolves.toEqual({ alreadyRunning: true });
      await expect(pause()).resolves.toEqual({ alreadyPaused: false });
      await expect(stateOf(machines.web)).resolves.toBe('paused');
      await expect(pause()).resolves.toEqual({ alreadyPaused: true });
      await expect(resume()).resolves.toEqual({ alreadyRunning: false });
      await expect(stateOf(machines.web)).resolves.toBe('running');
      expect(recorded.map(({ action }) => action)).toEqual(['pause', 'resume']);
    });

    it('does not pause a machine that is off', async () => {
      const target = await prepare(machines.db);
      await expect(
        use(target, ({ power }) => power!.pause()),
      ).rejects.toBeDefined();
      await expect(stateOf(machines.db)).resolves.toBe('shutoff');
    });

    it('reads the state from the host', async () => {
      const read = async (ref: MachineRef) =>
        use(await prepare(ref), ({ state }) => state!.read());
      await expect(read(machines.web)).resolves.toEqual({
        state: 'running',
        health: null,
      });
      await expect(read(machines.db)).resolves.toMatchObject({
        state: 'shut-off',
      });
      const target = await prepare(machines.web);
      fake.drop('a');
      await expect(
        use(target, ({ state }) => state!.read()),
      ).rejects.toMatchObject({ outcome: 'failed' });
    });

    it('resets a machine, which keeps the console of the run', async () => {
      const target = await prepare(machines.web);
      await use(target, ({ screen }) => screen!.capture());
      await use(target, ({ reset }) => reset!.reset());
      expect(recorded.map(({ action }) => action)).toEqual(['reset']);
      expect(leases[0].release).not.toHaveBeenCalled();
    });

    it('fails on a host that is not connected, without a change', async () => {
      const target = await prepare(machines.web);
      fake.drop('a');

      await expect(
        use(target, ({ power }) => power!.shutdown()),
      ).rejects.toMatchObject({
        outcome: 'failed',
        message: 'The shutdown failed: the host is not connected.',
      });
      expect(recorded).toEqual([]);
    });

    describe('behind another change of the machine', () => {
      /** A start of a-db that waits for another change of it. */
      const queuedStart = async (other: () => Promise<unknown>) => {
        const target = await prepare(machines.db);
        const ahead = other();
        await world.flush();
        const settled = use(target, ({ power }) => power!.start()).catch(
          (error: Error) => error,
        );
        await world.flush();
        return { ahead, settled };
      };

      it('reads the limit when its turn comes', async () => {
        openDeviceLimit.mockResolvedValue(2);
        let release!: () => void;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        const { ahead, settled } = await queuedStart(() =>
          world.changes.run({ kind: 'machine', ...machines.db }, () => held),
        );
        // One slot is taken by a-web, which runs.
        openDeviceLimit.mockResolvedValue(1);
        release();
        await ahead;

        await expect(settled).resolves.toMatchObject({
          response: { code: 'open_machine_quota_exceeded' },
        });
        expect(fake.callCount('start')).toBe(0);
      });
    });
  });

  describe('the console', () => {
    const capture = (target: PreparedTarget) =>
      use(target, ({ screen }) => screen!.capture());
    const viewersAre = (ref: MachineRef) =>
      consoleState.viewOf(ref).viewerInput;

    it.each([
      ['a force off', (ports: TargetAdapters) => ports.power!.forceOff()],
      [
        'a revert to a snapshot',
        (ports: TargetAdapters) => ports.snapshots!.revert('base'),
      ],
    ])('is taken anew after %s of the run', async (_, change) => {
      const target = await prepare(machines.web);
      await capture(target);
      await use<unknown>(target, change);
      expect(leases[0].release).toHaveBeenCalled();
      expect(viewersAre(machines.web)).toBe('block');

      await capture(target);
      expect(acquire).toHaveBeenCalledTimes(2);
    });

    describe('that is not set up', () => {
      const withStep = (uses: string) =>
        provider().prepare({
          target: { kind: 'virtual-machine', ...machines.web },
          ownerUserId: 'alice',
          definition: {
            spec: {
              steps: [
                {
                  id: 'loop',
                  type: 'repeat',
                  count: 1,
                  maxIterations: 1,
                  steps: [{ id: 'step', uses, with: {} }],
                },
              ],
            },
          } as never,
          needsOf: (name) => (name === 'screen.capture' ? ['screen'] : []),
          runId: 'run-1',
          workflowName: 'Nightly',
          authorization,
          signal: new AbortController().signal,
          admitWork: (operation) => operation(),
        });

      beforeEach(() => {
        fake.configureConsole('a', machines.web.uuid, { vnc: 'tcp' });
        fake.changeLiveConsole('a', machines.web.uuid, { vnc: 'tcp' });
      });

      it('refuses a run with a step for it, before the first step', async () => {
        await expect(withStep('screen.capture')).rejects.toThrow('not set up');
      });
    });
  });

  describe('snapshots', () => {
    const live = {
      ...base,
      name: 'live',
      state: 'running',
      memory: 'internal',
    } as const;

    it('refuses a name that the machine has', async () => {
      const target = await prepare(machines.web);
      await expect(
        use(target, ({ snapshots }) => snapshots!.create({ name: 'base' })),
      ).rejects.toMatchObject({ response: { code: 'snapshot_exists' } });
      expect(snapshotPort.create).not.toHaveBeenCalled();
    });

    it('deletes one, and says when there is none', async () => {
      const target = await prepare(machines.web);
      const remove = () =>
        use(target, ({ snapshots }) => snapshots!.delete('base'));
      await remove();
      expect(snapshotPort.delete).toHaveBeenCalledTimes(1);
      expect(snapshotPort.revert).not.toHaveBeenCalled();
      expect(recorded).toMatchObject([{ action: 'snapshot-delete' }]);

      snapshotPort.delete.mockRejectedValue(
        new LibvirtAdapterError('NotFound'),
      );
      await expect(remove()).rejects.toMatchObject({
        outcome: 'not_found',
        message:
          'Deleting the snapshot "base" failed: the virtual machine or the snapshot was not found on its host.',
      });
    });

    it('counts a stopped machine that comes back running against the limit of its owner', async () => {
      snapshotPort.list.mockResolvedValue([live]);
      const target = await prepare(machines.db);
      const revert = () =>
        use(target, ({ snapshots }) => snapshots!.revert('live'));
      // One slot is taken by a-web, which runs.
      openDeviceLimit.mockResolvedValue(1);
      await expect(revert()).rejects.toMatchObject({
        response: { code: 'open_machine_quota_exceeded' },
      });
      expect(snapshotPort.revert).not.toHaveBeenCalled();

      openDeviceLimit.mockResolvedValue(2);
      await revert();
      expect(openDeviceLimit).toHaveBeenLastCalledWith('alice');
      expect(snapshotPort.revert).toHaveBeenCalledTimes(1);
    });

    it.each(['create', 'revert', 'delete'] as const)(
      'says that a lost %s may have run, and does not repeat it',
      async (call) => {
        snapshotPort[call].mockRejectedValue(connectionLost);
        const target = await prepare(machines.web);
        const calls = {
          create: ({ snapshots }: TargetAdapters) =>
            snapshots!.create({ name: 'next' }),
          revert: ({ snapshots }: TargetAdapters) => snapshots!.revert('base'),
          delete: ({ snapshots }: TargetAdapters) => snapshots!.delete('base'),
        };
        await expect(use(target, calls[call])).rejects.toMatchObject({
          outcome: 'uncertain',
          message: expect.stringContaining('may have run'),
        });
        await vi.advanceTimersByTimeAsync(minuteMs);
        expect(snapshotPort[call]).toHaveBeenCalledTimes(1);
      },
    );

    it('does not say that a change may have run when only the read before it was lost', async () => {
      snapshotPort.list.mockRejectedValue(connectionLost);
      const target = await prepare(machines.web);
      await expect(
        use(target, ({ snapshots }) => snapshots!.revert('base')),
      ).rejects.toMatchObject({ outcome: 'failed' });
    });

    it('succeeds with a revert that ran, although the machine cannot be read after it', async () => {
      snapshotPort.revert.mockImplementation(async () => {
        fake.failNext('getMachine', new LibvirtAdapterError('HostUnavailable'));
      });
      const target = await prepare(machines.web);
      await expect(
        use(target, ({ snapshots }) => snapshots!.revert('base')),
      ).resolves.toBeUndefined();
    });

    it('sends no revert when the run is canceled while it still reads the machine', async () => {
      const run = new AbortController();
      let answer!: (snapshots: MachineSnapshot[]) => void;
      snapshotPort.list.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const target = await prepare(machines.web);
      const settled = use(target, ({ snapshots }) =>
        snapshots!.revert('base', run.signal),
      ).catch((error: Error) => error.message);
      await world.flush();
      run.abort(new Error('canceled'));
      await expect(settled).resolves.toBe('canceled');

      answer([base]);
      await world.flush();
      expect(snapshotPort.revert).not.toHaveBeenCalled();
    });
  });

  describe('waiting for a state', () => {
    const wait = async (
      ref: MachineRef,
      state: 'running' | 'shut-off' | 'guest-agent',
      { timeoutMs = 10 * minuteMs, signal }: Partial<WaitOptions> = {},
    ) => {
      const target = await prepare(ref);
      const outcome = { settled: 'waiting' };
      void use(target, ({ state: machine }) =>
        machine!.waitFor(state, { timeoutMs, signal }),
      ).then(
        () => (outcome.settled = 'reached'),
        (error: Error) => (outcome.settled = error.message),
      );
      await world.flush();
      return outcome;
    };
    type WaitOptions = { timeoutMs: number; signal: AbortSignal };

    describe('of a transient machine, which is gone from its host once it is off', () => {
      const goneAfter = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        await world.flush();
      };

      beforeEach(async () => {
        fake.undefineRunningMachine('a', machines.web.uuid);
        await goneAfter(1_000);
      });

      it('takes it as shut off in a step after the shutdown, and the run may succeed', async () => {
        const target = await prepare(machines.web);
        await use(target, ({ power }) => power!.shutdown());
        await goneAfter(1_000);

        await use(target, ({ state }) =>
          state!.waitFor('shut-off', { timeoutMs: minuteMs }),
        );
        await target.confirm!(new AbortController().signal);
      });

      it('does not take it as running', async () => {
        const target = await prepare(machines.web);
        await use(target, ({ power }) => power!.forceOff());

        await expect(
          use(target, ({ state }) =>
            state!.waitFor('running', { timeoutMs: minuteMs }),
          ),
        ).rejects.toMatchObject({ outcome: 'not_found' });
      });
    });

    it('stops at once when the run is canceled', async () => {
      const run = new AbortController();
      const off = await wait(machines.web, 'shut-off', { signal: run.signal });
      run.abort(new Error('canceled'));
      await world.flush();
      expect(off.settled).toBe('canceled');
    });

    it.each([
      ['virtual machines are turned off', 'are turned off'],
      ['the machine is gone', 'was not found'],
    ])('ends when %s', async (what, message) => {
      const off = await wait(machines.web, 'shut-off');
      if (what === 'the machine is gone')
        fake.removeMachineQuietly('a', machines.web.uuid);
      else world.enabled.delete('feature.virtual-machines');
      await vi.advanceTimersByTimeAsync(lookIntervalMs);
      await world.flush();
      expect(off.settled).toContain(message);
    });
  });
});

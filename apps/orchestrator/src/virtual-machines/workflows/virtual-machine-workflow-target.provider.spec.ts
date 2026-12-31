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
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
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
import { userContext } from '../lifecycle/machine-actions';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import { MachineSnapshotsService } from '../snapshots/machine-snapshots.service';
import { lookIntervalMs } from './machine-state-wait';
import { VirtualMachineWorkflowTargetProvider } from './virtual-machine-workflow-target.provider';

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
      { openDeviceLimit },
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

  it('names the machine it checks, not the app and profile of a device', async () => {
    const onPhase = vi.fn().mockResolvedValue(undefined);
    await provider().prepare({
      target: { kind: 'virtual-machine', ...machines.db },
      ownerUserId: 'alice',
      definition,
      needsOf,
      runId: 'run-1',
      workflowName: 'Nightly',
      authorization,
      signal: new AbortController().signal,
      admitWork: (operation) => operation(),
      onPhase,
    });
    expect(onPhase.mock.calls).toEqual([
      [
        {
          phase: 'checking-virtual-machine',
          message: 'Checking the virtual machine.',
        },
      ],
    ]);
  });

  describe('whose machine', () => {
    it('takes the machine of the owner of the workflow, and stores its host', async () => {
      await expect(admit(machines.db)).resolves.toEqual({
        targetKind: 'virtual-machine',
        targetHostId: 'a',
      });
    });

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

    it('does not find a machine without an owner', async () => {
      const uuid = fake.defineMachine('a', { name: 'unowned' });
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(admit({ hostId: 'a', uuid })).rejects.toThrow(
        'was not found',
      );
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

    it('stops at the next operation once the machine has another owner', async () => {
      const target = await prepare(machines.web);
      await world.own(machines.web, 'bob');

      await expect(
        use(target, ({ power }) => power!.shutdown()),
      ).rejects.toThrow('was not found');
      expect(recorded).toEqual([]);
    });
  });

  describe('asked by a schedule', () => {
    const tick = (ref: MachineRef = machines.db) => admit(ref, 'alice', true);
    const unowned =
      'The virtual machine was deleted, or it no longer belongs to the owner of this workflow.';

    it('takes a machine whose host is connected, also under another name', async () => {
      await expect(tick()).resolves.toMatchObject({ targetHostId: 'a' });
      fake.renameMachine('a', machines.db.uuid, 'renamed');
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(tick()).resolves.toMatchObject({ targetHostId: 'a' });
    });

    it('says that a machine was deleted', async () => {
      fake.undefineMachine('a', machines.db.uuid);
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(tick()).rejects.toThrow(unowned);
    });

    it('says the same of a machine that has another owner or none', async () => {
      await world.own(machines.db, 'bob');
      await expect(tick()).rejects.toThrow(unowned);
      // The account of the new owner is deleted.
      await world.metadata.clearOwners(['bob']);
      await expect(tick()).rejects.toThrow(unowned);
    });

    it('does not take the machine with the same UUID on another host', async () => {
      await expect(
        tick({ hostId: 'b', uuid: machines.db.uuid }),
      ).rejects.toThrow(unowned);
    });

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

    it('says first that virtual machines are turned off', async () => {
      fake.drop('a');
      world.enabled.delete('feature.virtual-machines');
      await expect(tick()).rejects.toMatchObject({
        response: { code: 'feature_disabled' },
      });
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

  it('authorizes the run once more before it may succeed', async () => {
    const target = await prepare(machines.web);
    authorize.mockRejectedValue(new Error('revoked'));
    await expect(target.confirm!(new AbortController().signal)).rejects.toThrow(
      'revoked',
    );
  });

  it('authorizes the run for the machine, and each command again', async () => {
    const target = await prepare(machines.web);
    expect(authorize).toHaveBeenLastCalledWith(
      { operation: 'attach' },
      expect.any(AbortSignal),
    );

    authorize.mockRejectedValue(new Error('revoked'));
    await expect(
      target.reauthorize!(undefined, 'machine.shutdown'),
    ).rejects.toThrow('revoked');
    expect(authorize).toHaveBeenLastCalledWith(
      { operation: 'attach', command: 'machine.shutdown' },
      undefined,
    );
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

    it('reports a long workflow name as far as the web app takes it', async () => {
      const target = await prepare(machines.db, 'alice', 'n'.repeat(500));

      await use(target, ({ power }) => power!.start());
      expect(recorded).toMatchObject([
        { actor: { workflow: { name: 'n'.repeat(200) } } },
      ]);
    });

    it('succeeds at once on a machine that runs, without asking the host to start it', async () => {
      const target = await prepare(machines.web);

      await expect(use(target, ({ power }) => power!.start())).resolves.toEqual(
        { alreadyRunning: true },
      );
      expect(fake.callCount('start')).toBe(0);
      expect(openDeviceLimit).not.toHaveBeenCalled();
    });

    it('lets the ledger refuse a start at the limit, although the run was authorized as an attach', async () => {
      // One slot is taken by a-web, which runs.
      openDeviceLimit.mockResolvedValue(1);
      const target = await prepare(machines.db);

      await expect(
        use(target, ({ power }) => power!.start()),
      ).rejects.toMatchObject({
        response: { code: 'open_machine_quota_exceeded' },
      });
      expect(openDeviceLimit).toHaveBeenCalledWith('alice');
      expect(fake.callCount('start')).toBe(0);
      await expect(stateOf(machines.db)).resolves.toBe('shutoff');
    });

    it('reads the limit when the machine is about to start, not when the run was prepared', async () => {
      const target = await prepare(machines.db);
      expect(openDeviceLimit).not.toHaveBeenCalled();
      openDeviceLimit.mockResolvedValue(2);

      await use(target, ({ power }) => power!.start());

      expect(openDeviceLimit).toHaveBeenCalledTimes(1);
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

    it('returns from a shutdown when the host accepted it, not when the machine is off', async () => {
      fake.ignoreShutdownRequests('a', machines.web.uuid);
      const target = await prepare(machines.web);

      await expect(use(target, ({ power }) => power!.shutdown())).resolves.toBe(
        'requested',
      );

      await expect(stateOf(machines.web)).resolves.toBe('running');
    });

    it.each([
      ['forceOff', 'force-off'],
      ['restart', 'reboot'],
    ] as const)('%s goes through the lifecycle as %s', async (port, action) => {
      const target = await prepare(machines.web);
      await use(target, ({ power }) => power![port]());
      expect(recorded.map((record) => record.action)).toEqual([action]);
    });

    it.each([
      ['start', machines.db, 'start'],
      ['shutdown', machines.web, 'shutdown'],
      ['restart', machines.web, 'reboot'],
    ] as const)(
      'says that a %s may have run when its answer is lost, and does not repeat it',
      async (port, ref, call) => {
        const target = await prepare(ref);
        fake.failNext(call, connectionLost);

        const failure = await use<unknown>(target, ({ power }) =>
          power![port](),
        ).catch((error: unknown) => error);

        expect(failure).toBeInstanceOf(TargetOperationError);
        expect(failure).toMatchObject({
          outcome: 'uncertain',
          message: expect.stringContaining('may have run'),
        });
        await vi.advanceTimersByTimeAsync(minuteMs);
        expect(recorded).toHaveLength(1);
      },
    );

    it.each([
      ['shutdown', machines.web, 'host_busy'],
      ['start', machines.db, 'host_busy'],
      ['shutdown', machines.web, 'gone'],
    ] as const)(
      'succeeds with a %s that the host accepted, although the machine cannot be read after it',
      async (port, ref, what) => {
        const target = await prepare(ref);
        const release = fake.hold(port);
        const step = use<unknown>(target, ({ power }) => power![port]());
        await world.flush();
        fake.failNext(
          'getMachine',
          what === 'gone'
            ? new LibvirtAdapterError('HostUnavailable')
            : new LibvirtAdapterError('Timeout', undefined, 'host_busy'),
        );
        release();

        await step;
        expect(fake.callCount(port)).toBe(1);
      },
    );

    it('turns off a transient machine, which is gone from its host then', async () => {
      const target = await prepare(machines.web);
      fake.undefineRunningMachine('a', machines.web.uuid);

      await use(target, ({ power }) => power!.forceOff());

      await expect(stateOf(machines.web)).rejects.toThrow('was not found');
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

    it('passes on what the host refused', async () => {
      const target = await prepare(machines.db);
      await expect(
        use(target, ({ power }) => power!.shutdown()),
      ).rejects.toMatchObject({ outcome: 'failed' });
    });

    it('says that the state of the machine does not allow a change', async () => {
      const target = await prepare(machines.db);
      await expect(
        use(target, ({ power }) => power!.shutdown()),
      ).rejects.toMatchObject({
        message:
          'The shutdown failed: the virtual machine is not in a state that allows it.',
        outcome: 'failed',
      });
    });

    it('runs nothing once virtual machines are turned off', async () => {
      const target = await prepare(machines.web);
      world.enabled.delete('feature.virtual-machines');

      await expect(
        use(target, ({ power }) => power!.forceOff()),
      ).rejects.toThrow('are turned off');
      // The machine runs, but a start may not even look at it.
      await expect(use(target, ({ power }) => power!.start())).rejects.toThrow(
        'Virtual machines are turned off, so they cannot run workflows.',
      );
      expect(recorded).toEqual([]);
    });

    describe('behind another change of the machine', () => {
      const queued = async (signal?: AbortSignal) => {
        const target = await prepare(machines.web);
        const release = fake.hold('reboot');
        const reboot = world.lifecycle.perform(
          userContext({ userId: 'alice', scope: 'owner' }),
          machines.web,
          'reboot',
        );
        await world.flush();
        const step = use(target, ({ power }) => power!.shutdown(signal));
        const settled = step.then(
          () => 'done',
          (error: Error) => error.message,
        );
        await world.flush();
        return { release, reboot, settled };
      };

      it('ends at once when the run is canceled before its turn, and sends nothing later', async () => {
        const run = new AbortController();
        const { release, reboot, settled } = await queued(run.signal);
        run.abort(new Error('canceled'));
        // The other change is still held.
        await expect(settled).resolves.toBe('canceled');

        release();
        await reboot;
        await world.flush();
        expect(fake.callCount('shutdown')).toBe(0);
        expect(recorded.map(({ action }) => action)).toEqual(['reboot']);
      });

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

      it('succeeds when the machine was started before its turn', async () => {
        const release = fake.hold('start');
        const { ahead, settled } = await queuedStart(() =>
          world.lifecycle.perform(
            userContext({ userId: 'alice', scope: 'owner' }),
            machines.db,
            'start',
          ),
        );
        release();
        await ahead;

        await expect(settled).resolves.toEqual({ alreadyRunning: true });
        expect(recorded).toHaveLength(1);
      });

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

      it('drops the change when virtual machines are turned off before its turn', async () => {
        const { release, reboot, settled } = await queued();
        world.enabled.delete('feature.virtual-machines');
        release();
        await reboot;

        await expect(settled).resolves.toContain('are turned off');
        expect(fake.callCount('shutdown')).toBe(0);
      });
    });

    it('waits for a change that was sent, although the run is canceled meanwhile', async () => {
      const target = await prepare(machines.web);
      const run = new AbortController();
      const release = fake.hold('shutdown');
      let settled = false;
      const step = use(
        target,
        ({ power }) => power!.shutdown(run.signal),
        run.signal,
      ).finally(() => {
        settled = true;
      });
      await world.flush();
      run.abort(new Error('canceled'));
      await world.flush();
      expect(settled).toBe(false);

      release();
      await step;
      await expect(stateOf(machines.web)).resolves.toBe('shutoff');
    });
  });

  describe('the console', () => {
    const capture = (target: PreparedTarget) =>
      use(target, ({ screen }) => screen!.capture());
    const viewersAre = (ref: MachineRef) =>
      consoleState.viewOf(ref).viewerInput;

    it('is given back when the run ends, and only then lets viewers type', async () => {
      const target = await prepare(machines.web);
      expect(acquire).not.toHaveBeenCalled();
      await capture(target);
      await capture(target);
      expect(acquire).toHaveBeenCalledTimes(1);
      expect(viewersAre(machines.web)).toBe('block');

      await target.release!();

      expect(leases[0].release).toHaveBeenCalled();
      expect(viewersAre(machines.web)).toBe('allow');
    });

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

    it('stays with the machine through a restart of the run, so another end is not expected', async () => {
      const target = await prepare(machines.web);
      await capture(target);
      await use(target, ({ power }) => power!.restart());
      expect(leases[0].release).not.toHaveBeenCalled();
      leases[0].end();
      await world.flush();

      await expect(capture(target)).rejects.toMatchObject({
        message: expect.stringContaining('The workflow did not do this.'),
      });
    });

    it('may end after a shutdown of the run, but not after a refused one', async () => {
      const target = await prepare(machines.web);
      await capture(target);
      await use(target, ({ power }) => power!.shutdown());
      leases[0].end();
      await world.flush();
      await expect(capture(target)).resolves.toBeDefined();

      fake.drop('a');
      await expect(
        use(target, ({ power }) => power!.shutdown()),
      ).rejects.toMatchObject({ outcome: 'failed' });
      leases[1].end();
      await world.flush();
      await expect(capture(target)).rejects.toMatchObject({
        message: expect.stringContaining('The workflow did not do this.'),
      });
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

      it('does not matter to a run without such a step', async () => {
        await expect(withStep('debug.log')).resolves.toBeDefined();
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

    it('takes and reverts to one as the workflow of the owner', async () => {
      const target = await prepare(machines.web);
      await use(target, ({ snapshots }) =>
        snapshots!.create({ name: 'next', description: 'Before the update' }),
      );
      await use(target, ({ snapshots }) => snapshots!.revert('base'));

      expect(snapshotPort.create).toHaveBeenCalledWith(
        machines.web,
        { name: 'next', description: 'Before the update' },
        undefined,
      );
      expect(snapshotPort.revert).toHaveBeenCalledTimes(1);
      const actor = {
        userId: 'alice',
        workflow: { name: 'Nightly', runId: 'run-1' },
      };
      expect(recorded).toMatchObject([
        { action: 'snapshot-create', actor },
        { action: 'snapshot-revert', actor },
      ]);
    });

    it('refuses a name that the machine has', async () => {
      const target = await prepare(machines.web);
      await expect(
        use(target, ({ snapshots }) => snapshots!.create({ name: 'base' })),
      ).rejects.toMatchObject({ response: { code: 'snapshot_exists' } });
      expect(snapshotPort.create).not.toHaveBeenCalled();
    });

    it('says that the snapshot to return to was not found', async () => {
      const target = await prepare(machines.web);
      await expect(
        use(target, ({ snapshots }) => snapshots!.revert('gone')),
      ).rejects.toMatchObject({
        outcome: 'not_found',
        message:
          'Reverting to the snapshot "gone" failed: the virtual machine or the snapshot was not found on its host.',
      });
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

    it('keeps the hardware that only administrators set', async () => {
      snapshotPort.definitionChanges.mockResolvedValue([
        { scope: 'setting', name: 'memtune' },
      ]);
      const target = await prepare(machines.web);
      await expect(
        use(target, ({ snapshots }) => snapshots!.revert('base')),
      ).rejects.toMatchObject({
        response: { code: 'snapshot_reserved_hardware' },
      });
      expect(snapshotPort.revert).not.toHaveBeenCalled();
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

    it('ends at once in the state, and soon after a change into it', async () => {
      await expect(wait(machines.web, 'running')).resolves.toEqual({
        settled: 'reached',
      });
      const off = await wait(machines.web, 'shut-off');
      expect(off.settled).toBe('waiting');

      fake.forceOffMachine('a', machines.web.uuid);
      await vi.advanceTimersByTimeAsync(1_000);
      await world.flush();

      expect(off.settled).toBe('reached');
    });

    it('takes a crashed machine as shut off', async () => {
      fake.changeMachineQuietly('a', machines.web.uuid, (detail) => {
        detail.state = 'crashed';
      });
      await expect(wait(machines.web, 'shut-off')).resolves.toEqual({
        settled: 'reached',
      });
    });

    describe('of a transient machine, which is gone from its host once it is off', () => {
      const goneAfter = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        await world.flush();
      };

      beforeEach(async () => {
        fake.undefineRunningMachine('a', machines.web.uuid);
        await goneAfter(1_000);
      });

      it('takes it as shut off while it waits', async () => {
        const off = await wait(machines.web, 'shut-off');
        expect(off.settled).toBe('waiting');
        fake.forceOffMachine('a', machines.web.uuid);
        await goneAfter(lookIntervalMs);
        expect(off.settled).toBe('reached');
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

    it('decides nothing on the snapshot of a host that is away', async () => {
      fake.drop('a');
      // The snapshot still says that the machine runs.
      const running = await wait(machines.web, 'running');
      await vi.advanceTimersByTimeAsync(minuteMs);
      expect(running.settled).toBe('waiting');

      fake.restore('a');
      await vi.advanceTimersByTimeAsync(lookIntervalMs);
      await world.flush();
      expect(running.settled).toBe('reached');
    });

    it('asks the guest agent only every few seconds', async () => {
      const before = fake.callCount('getInsights');
      const agent = await wait(machines.db, 'guest-agent');
      await vi.advanceTimersByTimeAsync(4 * lookIntervalMs + 100);
      expect(agent.settled).toBe('waiting');
      expect(fake.callCount('getInsights') - before).toBe(5);

      fake.startMachine('a', machines.db.uuid);
      await vi.advanceTimersByTimeAsync(lookIntervalMs);
      await world.flush();
      expect(agent.settled).toBe('reached');
    });

    it('stops at once when the run is canceled', async () => {
      const run = new AbortController();
      const off = await wait(machines.web, 'shut-off', { signal: run.signal });
      run.abort(new Error('canceled'));
      await world.flush();
      expect(off.settled).toBe('canceled');
    });

    it('ends at its own time limit', async () => {
      const off = await wait(machines.web, 'shut-off', { timeoutMs: 90_000 });
      await vi.advanceTimersByTimeAsync(89_000);
      expect(off.settled).toBe('waiting');
      await vi.advanceTimersByTimeAsync(1_000);
      await world.flush();
      expect(off.settled).toBe('Timed out waiting for the machine to be off.');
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

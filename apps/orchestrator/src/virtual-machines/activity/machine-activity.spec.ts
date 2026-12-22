import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import {
  type MachineActionContext,
  type MachineActionJournal,
  userContext,
} from '../lifecycle/machine-actions';
import { ActivityOutboxRepository } from '../persistence/activity-outbox.repository';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import {
  ActivityOutboxSender,
  activityEndpointPath,
  outboxRetryDelaysMs,
} from './activity-outbox.sender';
import type { ActivityReport } from './activity-rules';
import { MachineActivityRecorder } from './machine-activity.recorder';

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin = { userId: 'admin', scope: 'all' } as const;
const secret = 'shared-secret';

const configOf = () =>
  ({
    get: (key: string) =>
      ({
        'app.webInternalUrl': 'http://web.test:3000',
        'app.sharedSecret': secret,
      })[key],
  }) as unknown as ConfigService;

/** What the web app's endpoint is doing: answering or failing. */
interface WebEndpoint {
  received: { report: ActivityReport; secret: string | null }[];
  failures: (number | 'network')[];
  retentionDays: number;
}

const installWeb = (web: WebEndpoint) =>
  jest.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = new URL(String(input));
    expect(url.pathname).toBe(activityEndpointPath);
    const failure = web.failures.shift();
    if (failure === 'network') return Promise.reject(new TypeError('refused'));
    if (failure !== undefined)
      return Promise.resolve(new Response(null, { status: failure }));
    web.received.push({
      report: JSON.parse(String(init?.body)) as ActivityReport,
      secret: new Headers(init?.headers).get(orchestratorSecretHeader),
    });
    return Promise.resolve(
      Response.json({ auditRetentionDays: web.retentionDays }),
    );
  });

describe('virtual machine activity reporting', () => {
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let outbox: ActivityOutboxRepository;
  let sender: ActivityOutboxSender;
  let recorder: MachineActivityRecorder;
  let web: WebEndpoint;
  let fake: InMemoryLibvirt;

  /** Lets events, writes and the debounce of the read model settle. */
  const settle = async (ms = 400) => {
    await jest.advanceTimersByTimeAsync(ms);
    await world.flush();
  };

  /** What was delivered to the web app, as actor and action. */
  const delivered = () =>
    web.received.map(({ report }) => ({
      action: report.action,
      actor: report.actor,
      outcome: report.outcome,
      machine: report.machine.name,
    }));

  const start = async (offline = false) => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    web = { received: [], failures: [], retentionDays: 30 };
    installWeb(web);
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    const journal: MachineActionJournal = {
      begin: (record) => recorder.begin(record),
    };
    world = await openLifecycleWorld(fake, journal);
    outbox = world.database.outbox;
    sender = new ActivityOutboxSender(outbox, configOf());
    recorder = new MachineActivityRecorder(
      outbox,
      sender,
      world.model,
      fake.inventoryPort,
      fake.eventsPort,
      { isEnabled: (key: string) => world.enabled.has(key) } as never,
    );
    recorder.onModuleInit();
    if (!offline) sender.onModuleInit();
    await world.flush();
  };

  beforeEach(() => start());

  afterEach(async () => {
    recorder.onModuleDestroy();
    sender.onModuleDestroy();
    await world.close();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const act = (
    action: Parameters<typeof world.lifecycle.perform>[2],
    ref: { hostId: string; uuid: string },
    context: MachineActionContext = userContext(admin),
  ) => world.lifecycle.perform(context, ref, action);

  describe('own actions and outside changes', () => {
    it('reports an action once, by the calling user, and not again as an outside change', async () => {
      await act('start', machines.db);
      await settle();

      expect(delivered()).toEqual([
        {
          action: 'start',
          actor: { kind: 'user', userId: 'admin' },
          outcome: 'success',
          machine: 'a-db',
        },
      ]);
      expect(web.received[0].secret).toBe(secret);
      expect(await outbox.count()).toBe(0);
    });

    it.each([
      ['done', machines.db, 'success'],
      ['refused by the host', machines.web, 'failure'],
    ])(
      'names the workflow run behind an action that was %s',
      async (_, ref, outcome) => {
        const workflow = { name: 'Nightly', runId: 'run-1' };
        const context: MachineActionContext = {
          caller: { userId: 'alice', scope: 'owner' },
          actor: { kind: 'user', userId: 'alice', workflow },
        };
        await act('start', ref, context).catch(() => undefined);
        await settle();

        expect(web.received[0].report).toMatchObject({
          actor: { kind: 'user', userId: 'alice' },
          outcome,
          workflow,
        });
      },
    );

    it('carries the machine record’s display name and icon', async () => {
      await world.metadata.updateMetadata(admin, machines.db, {
        displayName: 'Database',
        icon: 'debian',
      });
      await act('start', machines.db);
      await settle();

      expect(web.received[0].report.machine).toMatchObject({
        name: 'a-db',
        displayName: 'Database',
        icon: 'debian',
      });
    });

    it('does not report the machine event of a force off that Rebroid ran', async () => {
      await act('force-off', machines.web);
      await settle();

      expect(delivered().map(({ action }) => action)).toEqual(['force-off']);
    });

    it('reports a start made outside Rebroid, naming the machine and the host', async () => {
      fake.startMachine('a', machines.db.uuid);
      await settle();

      expect(delivered()).toEqual([
        {
          action: 'start',
          actor: { kind: 'outside' },
          outcome: 'success',
          machine: 'a-db',
        },
      ]);
      expect(web.received[0].report.machine).toMatchObject({
        hostId: 'a',
        uuid: machines.db.uuid,
      });
    });

    it('reports an outside stop, pause, resume, define and undefine', async () => {
      fake.pauseMachine('a', machines.web.uuid);
      fake.resumeMachine('a', machines.web.uuid);
      fake.forceOffMachine('a', machines.web.uuid);
      const uuid = fake.defineMachine('a', { name: 'a-new' });
      await settle();
      fake.undefineMachine('a', uuid);
      await settle();

      expect(
        delivered().map(({ action, machine }) => [action, machine]),
      ).toEqual([
        ['pause', 'a-web'],
        ['resume', 'a-web'],
        ['stop', 'a-web'],
        ['define', 'a-new'],
        ['undefine', 'a-new'],
      ]);
      expect(delivered().every(({ actor }) => actor.kind === 'outside')).toBe(
        true,
      );
    });

    it('does not report configuration changes', async () => {
      fake.renameMachine('a', machines.web.uuid, 'renamed');
      fake.setMachineAutostart('a', machines.web.uuid, true);
      await settle();

      expect(delivered()).toEqual([]);
    });

    it('does not report networks and storage pools', async () => {
      fake.stopNetwork('a', seedA.networks[0].uuid);
      await settle();

      expect(delivered()).toEqual([]);
    });

    it('reports nothing while the feature is off', async () => {
      world.enabled.delete('feature.virtual-machines');
      fake.startMachine('a', machines.db.uuid);
      await settle();

      expect(delivered()).toEqual([]);
    });

    it('counts an event as Rebroid’s own only within the window after the action', async () => {
      await act('pause', machines.web);
      await settle(11_000);
      fake.resumeMachine('a', machines.web.uuid);
      fake.pauseMachine('a', machines.web.uuid);
      await settle();

      expect(
        delivered().map(({ action, actor }) => [action, actor.kind]),
      ).toEqual([
        ['pause', 'user'],
        ['resume', 'outside'],
        ['pause', 'outside'],
      ]);
    });

    it('explains each event of an action once: a second change in the window is outside', async () => {
      await act('pause', machines.web);
      fake.resumeMachine('a', machines.web.uuid);
      fake.pauseMachine('a', machines.web.uuid);
      await settle();

      expect(
        delivered().map(({ action, actor }) => [action, actor.kind]),
      ).toEqual([
        ['pause', 'user'],
        ['resume', 'outside'],
        ['pause', 'outside'],
      ]);
    });

    it('keeps explaining the stop of an accepted shutdown for minutes, not forever', async () => {
      world.fake.ignoreShutdownRequests('a', machines.web.uuid);
      await act('shutdown', machines.web);
      await settle(60_000);
      fake.forceOffMachine('a', machines.web.uuid);
      await settle();
      expect(delivered().map(({ action }) => action)).toEqual(['shutdown']);

      fake.startMachine('a', machines.web.uuid);
      await settle(6 * 60_000);
      fake.forceOffMachine('a', machines.web.uuid);
      await settle();
      expect(
        delivered().map(({ action, actor }) => [action, actor.kind]),
      ).toEqual([
        ['shutdown', 'user'],
        ['start', 'outside'],
        ['stop', 'outside'],
      ]);
    });
  });

  describe('a host that reports without end', () => {
    const flood = (count: number, uuidOf: (index: number) => string) => {
      for (let index = 0; index < count; index += 1) {
        fake.emit({
          hostId: 'a',
          kind: 'machine',
          uuid: uuidOf(index),
          change: 'started',
        });
      }
    };

    it('does not hold up what happens elsewhere or what Rebroid does', async () => {
      const getMachine = fake.inventoryPort.getMachine.bind(fake);
      jest
        .spyOn(fake.inventoryPort, 'getMachine')
        .mockImplementation((ref, signal) =>
          ref.uuid.startsWith('unknown')
            ? new Promise(() => undefined)
            : getMachine(ref, signal),
        );
      flood(4, (index) => `unknown-${index}`);
      fake.startMachine('b', seedB.machines[1].uuid);
      await act('start', machines.db);
      await settle();

      expect(
        web.received.map(({ report }) => [
          report.machine.hostId,
          report.actor.kind,
        ]),
      ).toEqual(
        expect.arrayContaining([
          ['a', 'user'],
          ['b', 'outside'],
        ]),
      );
    });

    it('is recorded up to a limit, and again a minute later', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockReturnValue();
      sender.onModuleDestroy();
      const add = jest.spyOn(outbox, 'add').mockResolvedValue();
      flood(1_500, () => machines.web.uuid);
      await settle();
      expect(add).toHaveBeenCalledTimes(1_000);
      expect(warn).toHaveBeenCalledTimes(1);

      await settle(60_000);
      flood(1, () => machines.web.uuid);
      await settle();
      expect(add).toHaveBeenCalledTimes(1_001);
    });
  });

  describe('actors', () => {
    it('reports a scheduled task by name although it acts with scope all', async () => {
      await act('start', machines.db, {
        caller: admin,
        actor: { kind: 'scheduled-task', taskName: 'Morning start' },
      });
      await settle();

      expect(delivered()).toEqual([
        expect.objectContaining({
          action: 'start',
          actor: { kind: 'scheduled_task', name: 'Morning start' },
        }),
      ]);
    });

    it('reports autostart with the value that was set', async () => {
      await world.lifecycle.setAutostart(
        userContext(admin),
        machines.web,
        true,
      );
      await settle();

      expect(web.received[0].report).toMatchObject({
        action: 'autostart',
        enabled: true,
      });
    });
  });

  describe('failed actions', () => {
    it('records a failure with its kind and not as an outside change', async () => {
      fake.failNext('forceOff', new LibvirtAdapterError('Failed'));

      await expect(act('force-off', machines.web)).rejects.toBeDefined();
      await settle();

      expect(web.received.map(({ report }) => report)).toEqual([
        expect.objectContaining({
          action: 'force-off',
          outcome: 'failure',
          failure: 'Failed',
        }),
      ]);
    });

    it('does not record a start refused for the open-machine limit', async () => {
      await world.own(machines.db, 'carol');
      await world.own(machines.web, 'carol');

      await expect(
        act('start', machines.db, userContext(admin, 1)),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'open_machine_quota_exceeded',
        }),
      });
      await settle();

      expect(delivered()).toEqual([]);
    });
  });

  describe('delivery', () => {
    it('retries with a growing delay while the web app fails, then delivers in order', async () => {
      web.failures.push(503, 'network', 500);
      await act('pause', machines.web);
      await act('resume', machines.web);
      await settle(0);

      expect(web.received).toEqual([]);
      expect(await outbox.count()).toBe(2);

      await settle(outboxRetryDelaysMs.first);
      expect(web.received).toEqual([]);
      await settle(outboxRetryDelaysMs.first * 2);
      expect(web.received).toEqual([]);
      await settle(outboxRetryDelaysMs.first * 4);

      expect(delivered().map(({ action }) => action)).toEqual([
        'pause',
        'resume',
      ]);
      expect(await outbox.count()).toBe(0);
    });

    it('keeps rows while the web app is down and delivers them after a restart of the sender', async () => {
      sender.onModuleDestroy();
      await act('pause', machines.web);
      await settle();
      expect(await outbox.count()).toBe(1);
      expect(web.received).toEqual([]);

      const restarted = new ActivityOutboxSender(outbox, configOf());
      restarted.onModuleInit();
      await settle();
      restarted.onModuleDestroy();

      expect(delivered().map(({ action }) => action)).toEqual(['pause']);
      expect(await outbox.count()).toBe(0);
    });

    it('drops an entry the web app refuses as invalid so it does not block the rest', async () => {
      web.failures.push(400);
      await act('pause', machines.web);
      await act('resume', machines.web);
      await settle();

      expect(delivered().map(({ action }) => action)).toEqual(['resume']);
      expect(await outbox.count()).toBe(0);
    });

    it('drops entries older than the audit retention the web app reported', async () => {
      const day = 24 * 60 * 60 * 1000;
      web.retentionDays = 2;
      await act('pause', machines.web);
      await settle();
      expect(web.received).toHaveLength(1);

      await outbox.add(
        new Date(Date.now() - 3 * day).toISOString(),
        '{"old":true}',
      );
      await outbox.add(
        new Date(Date.now() - day).toISOString(),
        '{"fresh":true}',
      );
      sender.wake();
      await settle();

      expect(web.received).toHaveLength(2);
      expect(web.received[1].report).toEqual({ fresh: true });
      expect(await outbox.count()).toBe(0);
    });
  });
});

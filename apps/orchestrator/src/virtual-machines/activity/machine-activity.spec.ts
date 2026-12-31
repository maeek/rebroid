import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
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
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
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
    await vi.advanceTimersByTimeAsync(ms);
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
    vi.useFakeTimers();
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
  });

  const act = (
    action: Parameters<typeof world.lifecycle.perform>[2],
    ref: { hostId: string; uuid: string },
    context: MachineActionContext = userContext(admin),
  ) => world.lifecycle.perform(context, ref, action);

  describe('own actions and outside changes', () => {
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

    it('is recorded up to a limit, and again a minute later', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
      sender.onModuleDestroy();
      const add = vi.spyOn(outbox, 'add').mockResolvedValue();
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
  });
});

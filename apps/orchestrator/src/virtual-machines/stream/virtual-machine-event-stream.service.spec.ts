import { EventEmitter } from 'node:events';
import {
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { serverPushFrameLimit } from '../../common/websocket-frame-limit';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { ConsoleAutomationState } from '../console/automation/console-automation-state';
import {
  InventoryReadModel,
  objectDebounceMs,
} from '../inventory/inventory-read-model.service';
import type { Caller } from '../scope/caller';
import {
  virtualMachineStreamPath,
  VirtualMachineEventStreamService,
} from './virtual-machine-event-stream.service';
import { inMemoryHostsPort } from '../../libvirt/testing/in-memory-hosts';

const [seedA, seedB] = seedHosts(['a', 'b']);
const web = seedA.machines[0];
const db = seedA.machines[1];
const ci = seedB.machines[0];

const admin: Caller = { userId: 'admin', scope: 'all' };
const alice: Caller = { userId: 'alice', scope: 'owner' };
const bob: Caller = { userId: 'bob', scope: 'owner' };

type Socket = EventEmitter & {
  readyState: number;
  bufferedAmount: number;
  send: jest.Mock;
  close: jest.Mock;
};
type Handler = (socket: Socket, request: { url: string }) => void;

const createSocket = (): Socket =>
  Object.assign(new EventEmitter(), {
    readyState: 1,
    bufferedAmount: 0,
    send: jest.fn(),
    close: jest.fn(),
  });

const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

const setup = async () => {
  const owners: Record<string, string> = {
    [`a/${web.uuid}`]: 'alice',
    [`b/${ci.uuid}`]: 'bob',
  };
  const fake = new InMemoryLibvirt([
    { id: 'a', seed: seedA },
    { id: 'b', seed: seedB },
  ]);
  const model = new InventoryReadModel(
    inMemoryHostsPort(fake),
    fake.inventoryPort,
    fake.eventsPort,
    {
      ownerOf: ({ hostId, uuid }: MachineRef) =>
        owners[`${hostId}/${uuid}`] ?? null,
    },
  );
  model.onModuleInit();
  await settle();
  const flag = { enabled: true, onChange: null as null | (() => void) };
  const features = {
    assertEnabled: () => {
      if (!flag.enabled)
        throw new FeatureDisabledException('feature.virtual-machines');
    },
    isEnabled: () => flag.enabled,
    subscribe: (listener: () => void) => {
      flag.onChange = listener;
      return () => {
        flag.onChange = null;
      };
    },
  };
  const automation = new ConsoleAutomationState();
  const service = new VirtualMachineEventStreamService(
    model,
    features as unknown as FeatureFlagsService,
    automation,
  );
  let handler: Handler | null = null;
  service.register({
    get: (path: string, _options: object, value: Handler) => {
      expect(path).toBe(virtualMachineStreamPath);
      handler = value;
    },
  } as never);
  const connect = (caller: Caller) => {
    const { token } = service.createSubscribeToken(caller);
    const socket = createSocket();
    handler!(socket, { url: `${virtualMachineStreamPath}?token=${token}` });
    return socket;
  };
  const sent = (socket: Socket) =>
    socket.send.mock.calls.map(([payload]) => JSON.parse(payload as string));
  const events = (socket: Socket) =>
    sent(socket)
      .filter(({ type }) => type === 'event')
      .map(({ event }) => event);
  return {
    fake,
    model,
    automation,
    flag,
    service,
    connect,
    sent,
    events,
    handler: () => handler!,
  };
};

describe('VirtualMachineEventStreamService', () => {
  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    jest.setSystemTime(new Date('2026-12-16T10:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('client frames', () => {
    it('are refused over the limit, ending the stream', async () => {
      const { connect } = await setup();
      const socket = connect(admin);
      const sentBefore = socket.send.mock.calls.length;

      socket.emit('message', Buffer.alloc(serverPushFrameLimit), true);
      expect(socket.close).not.toHaveBeenCalled();

      socket.emit('message', [Buffer.alloc(serverPushFrameLimit + 1)], false);
      expect(socket.close).toHaveBeenCalledWith(1009, expect.any(String));

      await wait(30_000);
      expect(socket.send.mock.calls).toHaveLength(sentBefore);
    });
  });

  describe('renewal', () => {
    const renew = (socket: Socket, token: string) =>
      socket.emit(
        'message',
        Buffer.from(JSON.stringify({ type: 'renew', token })),
        false,
      );

    it('keeps one stream and one snapshot for as long as new tokens arrive', async () => {
      const { service, connect, events } = await setup();
      const socket = connect(alice);

      for (let elapsed = 0; elapsed < 180_000; elapsed += 45_000) {
        await wait(45_000);
        renew(socket, service.createSubscribeToken(alice).token);
      }

      expect(socket.close).not.toHaveBeenCalled();
      expect(events(socket)).toHaveLength(1);

      // The last token carries it 60 seconds further, and no more.
      await wait(59_999);
      expect(socket.close).not.toHaveBeenCalled();
      await wait(1);
      expect(socket.close).toHaveBeenCalledWith(
        1008,
        'Virtual machine stream authorization expired.',
      );
    });

    it.each([
      ['another account', bob],
      ['another scope', { userId: 'alice', scope: 'all' } as Caller],
    ])(
      'ends the stream for %s, which has to start over',
      async (_, changed) => {
        const { service, connect } = await setup();
        const socket = connect(alice);

        renew(socket, service.createSubscribeToken(changed).token);

        expect(socket.close).toHaveBeenCalledWith(
          1012,
          'Virtual machine access changed.',
        );
      },
    );

    it('refuses a token that was used before', async () => {
      const { service, connect, handler } = await setup();
      const socket = connect(alice);
      const { token } = service.createSubscribeToken(alice);
      handler()(createSocket(), { url: `/?token=${token}` });

      renew(socket, token);

      expect(socket.close).toHaveBeenCalledWith(
        1008,
        'Virtual machine stream is not authorized.',
      );
    });

    it('ignores frames that are not a renewal', async () => {
      const { connect } = await setup();
      const socket = connect(alice);

      for (const frame of ['not json', 'null', '{"type":"renew"}', '{}'])
        socket.emit('message', Buffer.from(frame), false);

      expect(socket.close).not.toHaveBeenCalled();
    });

    it('does nothing for a stream that has ended', async () => {
      const { service, connect } = await setup();
      const socket = connect(alice);
      socket.emit('close');

      renew(socket, service.createSubscribeToken(bob).token);
      await wait(120_000);

      expect(socket.close).not.toHaveBeenCalled();
    });
  });

  describe('tokens', () => {
    it('expire, work once, and are bounded in number', async () => {
      const { service, handler } = await setup();
      const first = service.createSubscribeToken(admin);
      expect(first.expiresAt).toBe('2026-12-16T10:01:00.000Z');

      handler()(createSocket(), { url: `/?token=${first.token}` });
      expect(() =>
        handler()(createSocket(), { url: `/?token=${first.token}` }),
      ).toThrow(UnauthorizedException);

      const expired = service.createSubscribeToken(admin);
      await wait(60_000);
      expect(() =>
        handler()(createSocket(), { url: `/?token=${expired.token}` }),
      ).toThrow(UnauthorizedException);

      for (let index = 0; index < 10_000; index += 1) {
        service.createSubscribeToken(admin);
      }
      expect(() => service.createSubscribeToken(admin)).toThrow(
        ServiceUnavailableException,
      );
    });

    it('are not issued, and a stream does not open, while the feature is off', async () => {
      const { service, flag, handler } = await setup();
      const { token } = service.createSubscribeToken(admin);
      flag.enabled = false;

      expect(() => service.createSubscribeToken(admin)).toThrow(
        FeatureDisabledException,
      );
      const socket = createSocket();
      expect(() => handler()(socket, { url: `/?token=${token}` })).toThrow(
        FeatureDisabledException,
      );
      expect(socket.close).toHaveBeenCalledWith(
        1008,
        'Virtual machine stream is not authorized.',
      );
    });

    it('close the socket of a request with a bad token', async () => {
      const { handler } = await setup();
      const socket = createSocket();

      expect(() => handler()(socket, { url: '/?token=nope' })).toThrow(
        UnauthorizedException,
      );
      expect(socket.close).toHaveBeenCalledWith(
        1008,
        'Virtual machine stream is not authorized.',
      );
    });
  });

  describe('messages', () => {
    it('start with a snapshot of what the caller sees: its machines and every host', async () => {
      const { connect, events } = await setup();

      const socket = connect(alice);

      expect(events(socket)).toEqual([
        {
          kind: 'snapshot',
          hosts: [
            expect.objectContaining({
              hostId: 'a',
              available: true,
              stale: false,
            }),
            expect.objectContaining({ hostId: 'b', available: true }),
          ],
          machines: [
            expect.objectContaining({
              uuid: web.uuid,
              ownerUserId: 'alice',
              state: 'running',
            }),
          ],
        },
      ]);
    });

    it('give `all` every machine', async () => {
      const { connect, events } = await setup();

      expect(events(connect(admin))[0].machines).toHaveLength(5);
    });

    it('send a machine change only to the callers who may see it', async () => {
      const { fake, connect, events } = await setup();
      const forAlice = connect(alice);
      const forBob = connect(bob);
      const forAdmin = connect(admin);

      fake.pauseMachine('a', web.uuid);
      fake.startMachine('a', db.uuid);
      await wait(objectDebounceMs);

      expect(events(forAlice).slice(1)).toEqual([
        {
          kind: 'machine',
          machine: expect.objectContaining({ uuid: web.uuid, state: 'paused' }),
        },
      ]);
      expect(events(forBob).slice(1)).toEqual([]);
      expect(events(forAdmin).slice(1)).toEqual([
        {
          kind: 'machine',
          machine: expect.objectContaining({ uuid: web.uuid, state: 'paused' }),
        },
        {
          kind: 'machine',
          machine: expect.objectContaining({ uuid: db.uuid, state: 'running' }),
        },
      ]);
    });

    it('say which machines an automation holds in the snapshot, for the callers who see them', async () => {
      const { automation, connect, events } = await setup();
      automation.activate({ hostId: 'a', uuid: web.uuid }, 'block');
      automation.activate({ hostId: 'b', uuid: ci.uuid }, 'allow');

      const forAlice = connect(alice);
      const forAdmin = connect(admin);

      expect(events(forAlice)[0].consoles).toEqual([
        {
          hostId: 'a',
          uuid: web.uuid,
          console: { automation: 'active', viewerInput: 'block' },
        },
      ]);
      expect(events(forAdmin)[0].consoles).toHaveLength(2);
    });

    it('leave the consoles out of a snapshot when no automation holds one', async () => {
      const { connect, events } = await setup();

      expect(events(connect(admin))[0]).not.toHaveProperty('consoles');
    });

    it('announce an automation taking and leaving a console, only to callers who see the machine', async () => {
      const { automation, connect, events } = await setup();
      const forAlice = connect(alice);
      const forBob = connect(bob);

      automation.activate({ hostId: 'a', uuid: web.uuid }, 'allow');
      automation.activate({ hostId: 'a', uuid: web.uuid }, 'block');
      automation.deactivate({ hostId: 'a', uuid: web.uuid });

      expect(events(forAlice).slice(1)).toEqual([
        {
          kind: 'console',
          hostId: 'a',
          uuid: web.uuid,
          console: { automation: 'active', viewerInput: 'allow' },
        },
        {
          kind: 'console',
          hostId: 'a',
          uuid: web.uuid,
          console: { automation: 'active', viewerInput: 'block' },
        },
        {
          kind: 'console',
          hostId: 'a',
          uuid: web.uuid,
          console: { automation: 'idle', viewerInput: 'allow' },
        },
      ]);
      expect(events(forBob).slice(1)).toEqual([]);
    });

    it('announce the removal of a machine the caller was shown, and nothing for others', async () => {
      const { fake, connect, events } = await setup();
      const forAlice = connect(alice);
      const forBob = connect(bob);

      fake.undefineMachine('a', web.uuid);
      await settle();

      expect(events(forAlice).slice(1)).toEqual([
        { kind: 'machine-removed', hostId: 'a', uuid: web.uuid },
      ]);
      expect(events(forBob).slice(1)).toEqual([]);
    });

    it('announce the machines of a host that was disabled or removed, then the host', async () => {
      const { fake, connect, events } = await setup();
      const forAlice = connect(alice);
      const forBob = connect(bob);

      fake.disable('a');
      await settle();
      fake.deleteHost('b');
      await settle();

      expect(events(forAlice).slice(1)).toEqual([
        {
          kind: 'host',
          host: expect.objectContaining({ hostId: 'a', stale: true }),
        },
        { kind: 'machine-removed', hostId: 'a', uuid: web.uuid },
        {
          kind: 'host',
          host: expect.objectContaining({
            hostId: 'a',
            state: 'disabled',
            available: false,
          }),
        },
        {
          kind: 'host',
          host: expect.objectContaining({ hostId: 'b', available: false }),
        },
      ]);
      expect(events(forBob).slice(1)).toEqual([
        {
          kind: 'host',
          host: expect.objectContaining({ hostId: 'a', stale: true }),
        },
        {
          kind: 'host',
          host: expect.objectContaining({ hostId: 'a', state: 'disabled' }),
        },
        { kind: 'machine-removed', hostId: 'b', uuid: ci.uuid },
        {
          kind: 'host',
          host: expect.objectContaining({
            hostId: 'b',
            name: 'b',
            available: false,
          }),
        },
      ]);
    });

    it('send host states and freshness, and the rebuilt machines after a resync', async () => {
      const { fake, connect, events } = await setup();
      const socket = connect(alice);

      fake.drop('a');
      await settle();
      fake.pauseMachine('b', ci.uuid);
      fake.restore('a');
      await settle();

      expect(events(socket).slice(1)).toEqual([
        {
          kind: 'host',
          host: expect.objectContaining({
            hostId: 'a',
            state: 'unreachable',
            stale: true,
          }),
        },
        {
          kind: 'host',
          host: expect.objectContaining({
            hostId: 'a',
            state: 'connected',
            stale: true,
          }),
        },
        {
          kind: 'host-machines',
          host: expect.objectContaining({ hostId: 'a', stale: false }),
          machines: [expect.objectContaining({ uuid: web.uuid })],
        },
      ]);
    });

    it('send a heartbeat every 15 seconds', async () => {
      const { connect, sent } = await setup();
      const socket = connect(admin);

      await wait(15_000);

      expect(sent(socket).at(-1)).toEqual({
        type: 'heartbeat',
        at: '2026-12-16T10:00:15.000Z',
      });
    });

    it('stop after the socket closes', async () => {
      const { fake, connect, events } = await setup();
      const socket = connect(admin);

      socket.emit('close');
      fake.startMachine('a', db.uuid);
      await wait(objectDebounceMs);

      expect(events(socket)).toHaveLength(1);
    });

    it('close a consumer that is too slow', async () => {
      const { fake, connect } = await setup();
      const socket = connect(admin);
      socket.bufferedAmount = 2 * 1024 * 1024;

      fake.startMachine('a', db.uuid);
      await wait(objectDebounceMs);

      expect(socket.close).toHaveBeenCalledWith(
        1013,
        'Virtual machine stream consumer is too slow.',
      );
    });
  });

  describe('ending', () => {
    it('ends when its authorization expires, so a revoked caller is cut off and must ask again', async () => {
      const { fake, connect, events } = await setup();
      const socket = connect(alice);

      await wait(60_000);

      expect(socket.close).toHaveBeenCalledWith(
        1008,
        'Virtual machine stream authorization expired.',
      );
      fake.startMachine('a', db.uuid);
      fake.pauseMachine('a', web.uuid);
      await wait(objectDebounceMs);
      expect(events(socket)).toHaveLength(1);
    });

    it('ends every open stream when the feature is turned off', async () => {
      const { connect, flag } = await setup();
      const first = connect(alice);
      const second = connect(admin);

      flag.enabled = false;
      flag.onChange?.();

      for (const socket of [first, second]) {
        expect(socket.close).toHaveBeenCalledWith(
          1008,
          'Virtual machines are turned off.',
        );
      }
    });

    it('stays open when another feature changes', async () => {
      const { connect, flag } = await setup();
      const socket = connect(alice);

      flag.onChange?.();

      expect(socket.close).not.toHaveBeenCalled();
    });

    it('ends open streams when Rebroid shuts down', async () => {
      const { connect, service } = await setup();
      const socket = connect(alice);

      service.onModuleDestroy();

      expect(socket.close).toHaveBeenCalledWith(
        1001,
        'Rebroid is shutting down.',
      );
    });
  });
});

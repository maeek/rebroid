import {
  describe,
  it,
  expect,
  beforeEach,
  beforeAll,
  vi,
  type Mock,
} from 'vitest';
import { EventEmitter } from 'node:events';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { serverPushFrameLimit } from '../common/websocket-frame-limit';
import type { FeatureFlagKey } from '../feature-flags/feature-flag.registry';
import type { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import {
  browserEventsPath,
  BrowserEventStreamService,
  maxStreamsPerAccount,
  maxTokensPerAccount,
} from './browser-event-stream.service';
import type { BrowserFeed, BrowserGrant } from './contracts/browser-feed.port';
import { InProcessChangeBus } from './in-process-change-bus';

const machines: FeatureFlagKey = 'feature.virtual-machines';
const docker: FeatureFlagKey = 'feature.docker';

const alice: BrowserGrant = {
  userId: 'alice',
  scope: 'owner',
  feeds: [machines],
};
const bob: BrowserGrant = { userId: 'bob', scope: 'owner', feeds: [] };
const admin: BrowserGrant = { userId: 'admin', scope: 'all', feeds: [] };

type Socket = EventEmitter & {
  readyState: number;
  bufferedAmount: number;
  send: Mock;
  close: Mock;
};
type Handler = (socket: Socket, request: { url: string }) => void;

const createSocket = (): Socket =>
  Object.assign(new EventEmitter(), {
    readyState: 1,
    bufferedAmount: 0,
    send: vi.fn(),
    close: vi.fn(),
  });

const framesOf = (socket: Socket) =>
  socket.send.mock.calls.map(
    ([frame]) => JSON.parse(frame as string) as { type: string },
  );

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A feed that sends a snapshot and then whatever `emit` is given. */
const createFeed = (feature: FeatureFlagKey) => {
  const open = new Map<(event: object) => void, BrowserGrant>();
  const feed: BrowserFeed = {
    feature,
    open: (grant, send) => {
      open.set(send, grant);
      send({ kind: 'snapshot', feature });
      return () => {
        open.delete(send);
      };
    },
  };
  return {
    feed,
    openFor: () => [...open.values()].map(({ userId }) => userId),
    emit: (event: object) => {
      for (const send of open.keys()) send(event);
    },
  };
};

const setup = (enabled: FeatureFlagKey[] = [machines, docker]) => {
  const on = new Set(enabled);
  let announce: (() => void) | null = null;
  const features = {
    isEnabled: (key: FeatureFlagKey) => on.has(key),
    subscribe: (listener: () => void) => {
      announce = listener;
      return () => {
        announce = null;
      };
    },
  };
  const feeds: BrowserFeed[] = [];
  const changes = new InProcessChangeBus();
  const service = new BrowserEventStreamService(
    features as unknown as FeatureFlagsService,
    feeds,
    changes,
  );
  // A module adds its feed after the service was made.
  const machineFeed = createFeed(machines);
  const dockerFeed = createFeed(docker);
  feeds.push(machineFeed.feed, dockerFeed.feed);

  let handler: Handler | null = null;
  service.register({
    get: (path: string, _options: object, value: Handler) => {
      expect(path).toBe(browserEventsPath);
      handler = value;
    },
  } as never);
  const open = (token: string, socket = createSocket()) => {
    handler!(socket, { url: `${browserEventsPath}?token=${token}` });
    return socket;
  };
  return {
    service,
    feeds,
    changes,
    machineFeed,
    dockerFeed,
    open,
    connect: (grant: BrowserGrant, socket?: Socket) =>
      open(service.createToken(grant).token, socket),
    renew: (socket: Socket, token: string) =>
      socket.emit(
        'message',
        Buffer.from(JSON.stringify({ type: 'renew', token })),
        false,
      ),
    turn: (key: FeatureFlagKey, enable: boolean) => {
      if (enable) on.add(key);
      else on.delete(key);
      announce?.();
    },
    frames: framesOf,
  };
};

const snapshot = { kind: 'snapshot', feature: machines };
const events = (socket: Socket) =>
  framesOf(socket).filter(({ type }) => type === 'event');

describe('BrowserEventStreamService', () => {
  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T10:00:00.000Z'));
  });

  describe('opening', () => {
    it('says it is ready first, then sends the granted feeds from their snapshot on', () => {
      const { connect, frames, machineFeed, dockerFeed } = setup();

      const socket = connect(alice);
      machineFeed.emit({ kind: 'change' });
      dockerFeed.emit({ kind: 'change' });

      expect(frames(socket)).toEqual([
        { type: 'ready' },
        { type: 'event', event: snapshot },
        { type: 'event', event: { kind: 'change' } },
      ]);
    });

    it('already hears changes when it says it is ready', () => {
      const { connect, frames, turn } = setup([]);
      const socket = createSocket();
      // The feature is turned on while `ready` is on its way.
      socket.send.mockImplementationOnce(() => turn(machines, true));

      connect(alice, socket);

      expect(frames(socket)).toEqual([
        { type: 'ready' },
        { type: 'event', event: snapshot },
        { type: 'changed', topic: 'features' },
      ]);
    });

    it('works with every feature off and for an account without a feed', () => {
      const { connect, frames, machineFeed } = setup([]);

      for (const grant of [alice, bob]) {
        const socket = connect(grant);
        expect(frames(socket)).toEqual([{ type: 'ready' }]);
        expect(socket.close).not.toHaveBeenCalled();
      }
      expect(machineFeed.openFor()).toEqual([]);
    });

    it('sends a heartbeat every 15 seconds', async () => {
      const { connect, frames } = setup();
      const socket = connect(bob);

      await wait(15_000);

      expect(frames(socket).at(-1)).toEqual({
        type: 'heartbeat',
        at: '2026-12-16T10:00:15.000Z',
      });
    });

    it('ends when a feed cannot be opened, so the browser tries again', () => {
      const { connect, feeds, machineFeed } = setup();
      feeds.push({
        feature: machines,
        open: () => {
          throw new Error('broken');
        },
      });

      const socket = connect(alice);

      expect(socket.close).toHaveBeenCalledWith(1011, 'Live events failed.');
      expect(machineFeed.openFor()).toEqual([]);
    });
  });

  describe('tokens', () => {
    it('open one stream each', () => {
      const { service, open } = setup();
      const { token, expiresAt } = service.createToken(alice);
      expect(expiresAt).toBe('2026-12-16T10:01:00.000Z');

      expect(open(token).close).not.toHaveBeenCalled();
      for (const refused of [token, 'unknown', '']) {
        const socket = open(refused);
        expect(socket.close).toHaveBeenCalledWith(
          1008,
          'Live events are not authorized.',
        );
        expect(socket.send).not.toHaveBeenCalled();
      }
    });

    it('expire after 60 seconds, and are bounded in number', async () => {
      const { service, open } = setup();
      const { token } = service.createToken(alice);
      await wait(60_000);
      expect(open(token).close).toHaveBeenCalledWith(1008, expect.any(String));

      for (let index = 0; index < 10_000; index += 1)
        service.createToken({ ...alice, userId: `user-${index}` });
      expect(() => service.createToken(alice)).toThrow(
        ServiceUnavailableException,
      );
      await wait(60_000);
      expect(() => service.createToken(alice)).not.toThrow();
    });

    it('drop the oldest of an account that asks for too many, and nobody else’s', () => {
      const { service, open } = setup();
      const other = service.createToken(bob).token;
      const [oldest, second] = Array.from(
        { length: maxTokensPerAccount + 1 },
        () => service.createToken(alice).token,
      );

      expect(open(oldest).close).toHaveBeenCalledWith(1008, expect.any(String));
      expect(open(second).close).not.toHaveBeenCalled();
      expect(open(other).close).not.toHaveBeenCalled();
    });
  });

  describe('renewal', () => {
    it('keeps one stream and one snapshot for as long as new tokens arrive', async () => {
      const { service, connect, renew, frames } = setup();
      const socket = connect(alice);

      for (let elapsed = 0; elapsed < 180_000; elapsed += 45_000) {
        await wait(45_000);
        renew(socket, service.createToken(alice).token);
      }

      expect(socket.close).not.toHaveBeenCalled();
      expect(
        frames(socket).filter(({ type }) => type !== 'heartbeat'),
      ).toHaveLength(2);

      // The last token carries it 60 seconds further, and no more.
      await wait(59_999);
      expect(socket.close).not.toHaveBeenCalled();
      await wait(1);
      expect(socket.close).toHaveBeenCalledWith(
        1008,
        'The live events authorization expired.',
      );
    });

    it('counts from when the token was made, not from when it arrives', async () => {
      const { service, connect, renew } = setup();
      const socket = connect(alice);
      await wait(20_000);
      const { token } = service.createToken(alice);
      await wait(30_000);
      renew(socket, token);

      await wait(29_999);
      expect(socket.close).not.toHaveBeenCalled();
      await wait(1);
      expect(socket.close).toHaveBeenCalled();
    });

    it.each<[string, Partial<BrowserGrant>]>([
      ['another account', { userId: 'bob' }],
      ['another scope', { scope: 'all' }],
      ['another feed', { feeds: [docker] }],
      ['one feed more', { feeds: [machines, docker] }],
      ['one feed less', { feeds: [] }],
    ])('ends the stream for %s, which starts over', (_, change) => {
      const { service, connect, renew, machineFeed } = setup();
      const socket = connect(alice);

      renew(socket, service.createToken({ ...alice, ...change }).token);

      expect(socket.close).toHaveBeenCalledWith(
        1012,
        'The access to live events changed.',
      );
      expect(machineFeed.openFor()).toEqual([]);
    });

    it('takes the same feeds in another order as the same access', () => {
      const { service, connect, renew } = setup();
      const socket = connect({ ...alice, feeds: [machines, docker] });

      renew(
        socket,
        service.createToken({ ...alice, feeds: [docker, machines] }).token,
      );

      expect(socket.close).not.toHaveBeenCalled();
    });

    it('refuses a used or an expired token', async () => {
      const { service, connect, open, renew } = setup();
      const used = service.createToken(alice).token;
      open(used);
      const expired = service.createToken(alice).token;
      await wait(30_000);
      const first = connect(alice);
      const second = connect(alice);
      await wait(30_000);

      renew(first, used);
      renew(second, expired);

      for (const socket of [first, second]) {
        expect(socket.close).toHaveBeenCalledWith(
          1008,
          'Live events are not authorized.',
        );
      }
    });

    it('renews only the tab that asked', async () => {
      const { service, connect, renew } = setup();
      const first = connect(alice);
      const second = connect(alice);
      await wait(45_000);
      renew(first, service.createToken(alice).token);

      await wait(15_000);

      expect(first.close).not.toHaveBeenCalled();
      expect(second.close).toHaveBeenCalledWith(1008, expect.any(String));
    });

    it('does nothing for a stream that has ended', async () => {
      const { service, connect, renew } = setup();
      const socket = connect(alice);
      socket.emit('close');

      renew(socket, service.createToken(bob).token);
      await wait(120_000);

      expect(socket.close).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('ignores frames that are not a renewal', () => {
      const { connect } = setup();
      const socket = connect(alice);

      for (const frame of ['not json', 'null', '{"type":"renew"}', '{}'])
        socket.emit('message', Buffer.from(frame), false);

      expect(socket.close).not.toHaveBeenCalled();
    });
  });

  describe('switching a feature', () => {
    it('opens and closes only its own feed, on the open stream', () => {
      const { connect, frames, turn, machineFeed, dockerFeed } = setup([
        docker,
      ]);
      const socket = connect({ ...alice, feeds: [machines, docker] });
      expect(machineFeed.openFor()).toEqual([]);

      turn(machines, true);
      expect(machineFeed.openFor()).toEqual(['alice']);
      expect(frames(socket)).toContainEqual({ type: 'event', event: snapshot });

      turn(machines, false);
      machineFeed.emit({ kind: 'change' });
      expect(machineFeed.openFor()).toEqual([]);
      expect(dockerFeed.openFor()).toEqual(['alice']);
      expect(events(socket)).toHaveLength(2);

      turn(machines, true);
      expect(events(socket)).toHaveLength(3);
      expect(socket.close).not.toHaveBeenCalled();
    });

    it('does not open a feed twice when something else changes', () => {
      const { connect, turn } = setup();
      const socket = connect(alice);

      turn(docker, false);

      expect(events(socket)).toEqual([{ type: 'event', event: snapshot }]);
    });

    it('does not open a feed the account was not granted', () => {
      const { connect, turn } = setup([]);
      const socket = connect(bob);

      turn(machines, true);

      expect(events(socket)).toEqual([]);
    });

    it('tells every account that the features changed', () => {
      const { connect, frames, turn } = setup();
      const sockets = [connect(bob), connect(admin)];

      turn(docker, false);

      for (const socket of sockets) {
        expect(frames(socket)).toEqual([
          { type: 'ready' },
          { type: 'changed', topic: 'features' },
        ]);
      }
    });
  });

  describe('changes', () => {
    const changed = { type: 'changed', topic: 'restore' };

    it('meant for everyone reach everyone', () => {
      const { changes, connect, frames } = setup([]);
      const sockets = [connect(alice), connect(bob), connect(admin)];

      changes.publish('restore', 'everyone');

      for (const socket of sockets)
        expect(frames(socket)).toEqual([{ type: 'ready' }, changed]);
    });

    it('with an owner reach every tab of the owner and administrators, and nobody else', () => {
      const { changes, connect, frames } = setup([]);
      const told = [connect(alice), connect(alice), connect(admin)];
      const other = connect(bob);

      changes.publish('restore', { ownerUserId: 'alice' });

      for (const socket of told) expect(frames(socket).at(-1)).toEqual(changed);
      expect(frames(other)).toEqual([{ type: 'ready' }]);
    });

    it('of something without an owner reach administrators only', () => {
      const { changes, connect, frames } = setup([]);
      const other = connect(alice);
      const told = connect(admin);

      changes.publish('restore', { ownerUserId: null });

      expect(frames(told).at(-1)).toEqual(changed);
      expect(frames(other)).toEqual([{ type: 'ready' }]);
    });

    it('during `ready` are not missed', () => {
      const { changes, connect, frames } = setup([]);
      const socket = createSocket();
      socket.send.mockImplementationOnce(() =>
        changes.publish('restore', 'everyone'),
      );

      connect(bob, socket);

      expect(frames(socket)).toEqual([{ type: 'ready' }, changed]);
    });

    it('reach the others when one tab is too slow', () => {
      const { changes, connect, frames } = setup([]);
      const slow = connect(alice);
      const other = connect(alice);
      slow.bufferedAmount = 2 * 1024 * 1024;

      changes.publish('restore', 'everyone');

      expect(slow.close).toHaveBeenCalledWith(1013, expect.any(String));
      expect(frames(other).at(-1)).toEqual(changed);
    });
  });

  describe('revocation', () => {
    it('closes every stream of the accounts and drops their unused tokens, with every feature off', () => {
      const { service, connect, open } = setup([]);
      const tabs = [connect(alice), connect(alice)];
      const other = connect(bob);
      const unused = service.createToken(alice).token;
      const kept = service.createToken(bob).token;

      service.revoke(['alice', 'nobody']);

      for (const socket of tabs) {
        expect(socket.close).toHaveBeenCalledWith(
          1008,
          'Live events were revoked.',
        );
      }
      expect(open(unused).close).toHaveBeenCalledWith(1008, expect.any(String));
      expect(other.close).not.toHaveBeenCalled();
      expect(open(kept).close).not.toHaveBeenCalled();
    });

    it('lets the account back in with a new token', () => {
      const { service, connect } = setup();
      connect(alice);
      service.revoke(['alice']);

      expect(connect(alice).close).not.toHaveBeenCalled();
    });

    it('ends a stream whose renewal was on its way', () => {
      const { service, connect, renew } = setup();
      const socket = connect(alice);
      const { token } = service.createToken(alice);

      service.revoke(['alice']);
      renew(socket, token);

      expect(socket.close).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('limits', () => {
    it('refuses one stream too many of an account, until another closes', () => {
      const { connect } = setup();
      const streams = Array.from({ length: maxStreamsPerAccount }, () =>
        connect(alice),
      );

      const refused = connect(alice);
      expect(refused.close).toHaveBeenCalledWith(
        1013,
        'Too many live streams are open.',
      );
      expect(refused.send).not.toHaveBeenCalled();
      expect(connect(bob).close).not.toHaveBeenCalled();

      streams[0].emit('close');
      expect(connect(alice).close).not.toHaveBeenCalled();
    });

    it('closes a consumer that is too slow and releases its feeds', () => {
      const { connect, machineFeed, frames } = setup();
      const slow = connect(alice);
      const other = connect(alice);
      slow.bufferedAmount = 2 * 1024 * 1024;

      machineFeed.emit({ kind: 'change' });

      expect(slow.close).toHaveBeenCalledWith(
        1013,
        'The live events consumer is too slow.',
      );
      expect(machineFeed.openFor()).toEqual(['alice']);
      expect(frames(other)).toHaveLength(3);
    });

    it('releases a feed whose own snapshot was too much', () => {
      const { connect, turn, machineFeed } = setup([]);
      const socket = connect(alice);
      socket.bufferedAmount = 2 * 1024 * 1024;

      turn(machines, true);

      expect(socket.close).toHaveBeenCalledWith(1013, expect.any(String));
      expect(machineFeed.openFor()).toEqual([]);
    });

    it('refuses client frames over the limit', async () => {
      const { connect } = setup();
      const socket = connect(alice);

      socket.emit('message', Buffer.alloc(serverPushFrameLimit), true);
      expect(socket.close).not.toHaveBeenCalled();
      socket.emit('message', Buffer.alloc(serverPushFrameLimit + 1), false);

      expect(socket.close).toHaveBeenCalledWith(1009, expect.any(String));
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it.each(['close', 'error'])(
    'leaves nothing behind after a socket’s %s',
    (event) => {
      const { connect, machineFeed } = setup();
      const socket = connect(alice);

      socket.emit(event);

      expect(machineFeed.openFor()).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('ends every stream when Rebroid shuts down, and takes no new one', () => {
    const { service, changes, connect, open, frames, machineFeed } = setup();
    const socket = connect(alice);
    const { token } = service.createToken(alice);

    service.onModuleDestroy();
    changes.publish('restore', 'everyone');

    expect(frames(socket)).toHaveLength(2);
    expect(socket.close).toHaveBeenCalledWith(
      1001,
      'Rebroid is shutting down.',
    );
    expect(open(token).close).toHaveBeenCalledWith(1008, expect.any(String));
    expect(() => service.createToken(alice)).toThrow(
      ServiceUnavailableException,
    );
    expect(machineFeed.openFor()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

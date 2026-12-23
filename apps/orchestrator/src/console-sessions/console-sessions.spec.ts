import type { WebSocket } from '@fastify/websocket';
import { HttpException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import type { ConsoleAccount } from './console-session-monitor';
import {
  admitWindowMs,
  type ConsoleSessionData,
} from './console-session.store';
import {
  ConsoleSessions,
  type ClaimedConsole,
  type ConsoleSessionLimits,
} from './console-sessions';

/** A kind whose targets are called `t1`, `t2` and so on, with a run of its own. */
interface FakeSession extends ConsoleSessionData {
  readonly run: number;
}

class FakeSocket extends EventEmitter {
  readyState = 1;

  ping(_data: unknown, _mask: unknown, callback: (error?: Error) => void) {
    callback();
  }
}

const account = (userId: string): ConsoleAccount => ({
  userId,
  accountSessionId: '11111111-1111-4111-8111-111111111111',
});

const openKind = () => {
  const limits: ConsoleSessionLimits = {
    maxPerTarget: 2,
    maxPerUser: 3,
    maxSessions: 4,
    idleMs: null,
    lifetimeMs: null,
  };
  const kind = { enabled: true };
  const onMint = jest.fn();
  const closeSocket = jest.fn();
  const sessions = new ConsoleSessions<FakeSession>({
    limits: () => limits,
    isEnabled: () => kind.enabled,
    limitCode: 'console_session_limit',
    limitMessages: {
      target: 'The target is full.',
      user: 'The user is full.',
      total: 'The kind is full.',
    },
    onMint,
    closeSocket,
  });
  const mint = (
    userId = 'alice',
    targetKey = 't1',
    prepared: Promise<void> = Promise.resolve(),
  ) =>
    sessions.mint(userId, async (attempt) => {
      await prepared;
      return attempt.store({ id: randomUUID(), userId, targetKey, run: 7 });
    });
  const claim = (id: string): ClaimedConsole<FakeSession> => {
    const claimed = sessions.claim(id);
    if (!claimed) throw new Error('The session was not handed out.');
    return claimed;
  };
  /** Mints, claims and opens a console. */
  const open = async (userId?: string, targetKey?: string) => {
    const claimed = claim((await mint(userId, targetKey)).id);
    const socket = new FakeSocket();
    const identity = account(claimed.session.userId);
    const monitor = sessions.open(
      claimed,
      socket as unknown as WebSocket,
      identity,
      () => Promise.resolve({ state: 'granted', identity }),
    );
    if (!monitor) throw new Error('The console did not open.');
    return { ...claimed, socket, monitor };
  };
  return {
    sessions,
    limits,
    kind,
    onMint,
    closeSocket,
    mint,
    claim,
    open,
  };
};

/** The refusal of a mint: its status and body. */
const refusalOf = async (minting: Promise<unknown>) => {
  const error = await minting.then(
    () => null,
    (reason: unknown) => reason,
  );
  if (!(error instanceof HttpException)) {
    throw new Error('The mint was not refused.');
  }
  return { status: error.getStatus(), body: error.getResponse() };
};

const revoked = {
  status: 403,
  body: {
    statusCode: 403,
    code: 'forbidden',
    message: 'Console access was revoked.',
  },
};

const overLimit = (message: string) => ({
  status: 429,
  body: { statusCode: 429, code: 'console_session_limit', message },
});

/** A promise and the way to settle it. */
const gate = () => {
  let release: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { opened, release };
};

describe('ConsoleSessions', () => {
  let k: ReturnType<typeof openKind>;

  beforeEach(() => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    k = openKind();
  });

  afterEach(() => jest.useRealTimers());

  describe('claiming', () => {
    it('hands a session out once, with the data of its kind', async () => {
      const { id } = await k.mint();

      expect(k.claim(id).session).toMatchObject({
        id,
        userId: 'alice',
        targetKey: 't1',
        run: 7,
      });
      expect(k.sessions.claim(id)).toBeNull();
    });

    it('answers unknown, expired, used and refused sessions alike', async () => {
      const expired = await k.mint('alice', 't1');
      jest.advanceTimersByTime(admitWindowMs);
      const refused = k.claim((await k.mint('alice', 't2')).id);
      k.sessions.release(refused.session);

      expect(k.sessions.claim(randomUUID())).toBeNull();
      expect(k.sessions.claim(expired.id)).toBeNull();
      expect(k.sessions.claim(refused.session.id)).toBeNull();
    });
  });

  describe('a mint in flight', () => {
    it('is refused when its user was revoked meanwhile, and only then', async () => {
      const { opened, release } = gate();
      const alice = k.mint('alice', 't1', opened);
      const bob = k.mint('bob', 't1', opened);

      expect(k.sessions.revokeForUsers(['alice'])).toBe(0);
      release();

      expect(await refusalOf(alice)).toEqual(revoked);
      await expect(bob).resolves.toMatchObject({ userId: 'bob' });
      await expect(k.mint('alice')).resolves.toMatchObject({ userId: 'alice' });
      expect(k.onMint.mock.calls).toEqual([
        ['revoked'],
        ['minted'],
        ['minted'],
      ]);
    });

    it('is refused when everyone was revoked, or everything closed', async () => {
      const first = gate();
      const alice = k.mint('alice', 't1', first.opened);
      k.sessions.revokeForUsers(null);
      first.release();
      const second = gate();
      const bob = k.mint('bob', 't1', second.opened);
      k.sessions.closeAll('closed');
      second.release();

      expect(await Promise.all([refusalOf(alice), refusalOf(bob)])).toEqual([
        revoked,
        revoked,
      ]);
    });

    it('is refused when its kind was turned off meanwhile', async () => {
      const { opened, release } = gate();
      const minting = k.mint('alice', 't1', opened);

      k.kind.enabled = false;
      release();

      expect(await refusalOf(minting)).toEqual(revoked);
    });

    it('lets the kind ask before its own last checks', async () => {
      const minting = k.sessions.mint('alice', async (attempt) => {
        attempt.assertAllowed();
        k.sessions.revokeForUsers(['alice']);
        attempt.assertAllowed();
        throw new Error('Not reached.');
      });

      expect(await refusalOf(minting)).toEqual(revoked);
    });

    it('passes the failure of the kind’s own checks on, and stores nothing', async () => {
      const failure = new Error('The target is off.');

      await expect(k.mint('alice', 't1', Promise.reject(failure))).rejects.toBe(
        failure,
      );
      expect(k.sessions.list()).toEqual([]);
      expect(k.onMint).not.toHaveBeenCalled();
    });
  });

  describe('limits', () => {
    it('refuses past the limit of a target', async () => {
      await k.mint('alice', 't1');
      await k.mint('bob', 't1');

      expect(await refusalOf(k.mint('carol', 't1'))).toEqual(
        overLimit('The target is full.'),
      );
      expect(k.onMint).toHaveBeenLastCalledWith('limit');
    });

    it('refuses past the limit of a user', async () => {
      for (const target of ['t1', 't2', 't3']) await k.mint('alice', target);

      expect(await refusalOf(k.mint('alice', 't4'))).toEqual(
        overLimit('The user is full.'),
      );
    });

    it('refuses past the limit of the kind', async () => {
      for (const n of [1, 2, 3, 4]) await k.mint(`u${n}`, `t${n}`);

      expect(await refusalOf(k.mint('u5', 't5'))).toEqual(
        overLimit('The kind is full.'),
      );
    });

    it('counts the sessions of two kinds separately', async () => {
      const other = openKind();
      const session = await k.mint('alice', 't1');
      await k.mint('alice', 't1');

      await expect(other.mint('alice', 't1')).resolves.toBeDefined();
      expect(other.sessions.claim(session.id)).toBeNull();
      other.sessions.closeAll('closed');
      expect(k.sessions.list()).toHaveLength(2);
    });

    it('frees the place of a session that nobody opened within a minute', async () => {
      k.limits.maxPerTarget = 1;
      await k.mint('alice', 't1');

      jest.advanceTimersByTime(admitWindowMs - 1);
      expect((await refusalOf(k.mint('bob', 't1'))).status).toBe(429);
      jest.advanceTimersByTime(1);

      await expect(k.mint('bob', 't1')).resolves.toBeDefined();
    });

    it('keeps the place of an open console until it ends', async () => {
      k.limits.maxPerTarget = 1;
      const { session, monitor } = await k.open('alice', 't1');
      monitor.startStreaming();

      jest.advanceTimersByTime(admitWindowMs);
      expect((await refusalOf(k.mint('bob', 't1'))).status).toBe(429);
      monitor.dispose();
      k.sessions.release(session);

      await expect(k.mint('bob', 't1')).resolves.toBeDefined();
    });

    it.each(['maxPerTarget', 'maxPerUser', 'maxSessions'] as const)(
      'does not open a console past %s, when it was lowered since the mint',
      async (name) => {
        const first = await k.open('alice', 't1');
        const claimed = k.claim((await k.mint('alice', 't1')).id);

        k.limits[name] = 1;
        const opened = k.sessions.open(
          claimed,
          new FakeSocket() as unknown as WebSocket,
          account('alice'),
          () => Promise.resolve({ state: 'unreachable' }),
        );

        expect(opened).toBeNull();
        expect(claimed.session.open).toBe(false);
        first.monitor.dispose();
      },
    );
  });

  describe('an open console', () => {
    it('ends when it is not set up within 10 seconds', async () => {
      const { controller, socket, monitor } = await k.open();

      await jest.advanceTimersByTimeAsync(9_999);
      expect(controller.signal.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(1);

      expect(controller.signal.reason).toBe('upstream_failed');
      expect(k.closeSocket).toHaveBeenCalledWith(socket, 'upstream_failed');
      monitor.dispose();
    });

    it.each([
      ['idle', 'idleMs'],
      ['expired', 'lifetimeMs'],
    ] as const)('ends as %s after its %s', async (reason, name) => {
      k.limits[name] = 5_000;
      const { controller, monitor } = await k.open();

      await jest.advanceTimersByTimeAsync(5_000);

      expect(controller.signal.reason).toBe(reason);
      monitor.dispose();
    });
  });

  describe('ending consoles', () => {
    it('closes what is open and forgets what is not, where it matches', async () => {
      const open = await k.open('alice', 't1');
      const elsewhere = await k.open('alice', 't2');
      const pending = await k.mint('bob', 't1');

      const closed = k.sessions.closeWhere(
        ({ targetKey }) => targetKey === 't1',
        'machine_stopped',
      );

      expect(closed).toBe(2);
      expect(open.controller.signal.reason).toBe('machine_stopped');
      expect(k.closeSocket.mock.calls).toEqual([
        [open.socket, 'machine_stopped'],
      ]);
      expect(elsewhere.controller.signal.aborted).toBe(false);
      expect(k.sessions.claim(pending.id)).toBeNull();
      open.monitor.dispose();
      elsewhere.monitor.dispose();
    });

    it('reaches a session that was claimed and has not opened yet', async () => {
      const { controller } = k.claim((await k.mint()).id);

      k.sessions.revokeForUsers(['alice']);

      expect(controller.signal.reason).toBe('revoked');
    });

    it('forgets unopened sessions and leaves open consoles alone', async () => {
      const open = await k.open('alice', 't1');
      const pending = await k.mint('alice', 't1');

      k.sessions.forgetPending(({ targetKey }) => targetKey === 't1');

      expect(open.controller.signal.aborted).toBe(false);
      expect(k.sessions.claim(pending.id)).toBeNull();
      open.monitor.dispose();
    });

    it('closes the consoles of the users it is given, or of everyone', async () => {
      const alice = await k.open('alice', 't1');
      const bob = await k.open('bob', 't1');

      expect(k.sessions.revokeForUsers(['alice', 'nobody'])).toBe(1);
      expect(alice.controller.signal.reason).toBe('revoked');
      expect(bob.controller.signal.aborted).toBe(false);
      k.sessions.revokeForUsers(null);

      expect(bob.controller.signal.reason).toBe('revoked');
      alice.monitor.dispose();
      bob.monitor.dispose();
    });
  });

  it('names every target with a console once', async () => {
    const consoles = [
      await k.open('alice', 't1'),
      await k.open('bob', 't1'),
      await k.open('alice', 't2'),
    ];
    await k.mint('carol', 't3');

    expect(k.sessions.openTargets().map(({ targetKey }) => targetKey)).toEqual([
      't1',
      't2',
    ]);
    expect(k.sessions.list()).toHaveLength(4);
    for (const { monitor } of consoles) monitor.dispose();
  });

  describe('shutdown', () => {
    /** Whether a promise settled, after some real time: the wait of a shutdown is not faked. */
    const settled = async (promise: Promise<void>) => {
      let isSettled = false;
      void promise.then(() => {
        isSettled = true;
      });
      await delay(120);
      return isSettled;
    };

    it('closes everything and waits for the consoles to be gone', async () => {
      const { session, controller, monitor } = await k.open('alice', 't1');
      const pending = await k.mint('bob', 't2');

      const shutdown = k.sessions.shutdown();

      expect(controller.signal.reason).toBe('closed');
      expect(k.sessions.claim(pending.id)).toBeNull();
      expect(await settled(shutdown)).toBe(false);
      monitor.dispose();
      k.sessions.release(session);
      await shutdown;
    });

    it('goes on after 10 seconds without them', async () => {
      const { monitor } = await k.open();

      const shutdown = k.sessions.shutdown();
      jest.advanceTimersByTime(9_999);
      expect(await settled(shutdown)).toBe(false);
      jest.advanceTimersByTime(1);

      await shutdown;
      monitor.dispose();
    });
  });
});

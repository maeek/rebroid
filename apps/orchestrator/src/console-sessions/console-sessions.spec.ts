import type { WebSocket } from '@fastify/websocket';
import { HttpException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import {
  closeConsoleSocket,
  type ConsoleCloseReason,
} from './console-close-reasons';
import type { ConsoleAccessCheck } from './console-session-monitor';
import {
  admitWindowMs,
  type ConsoleSessionData,
} from './console-session.store';
import {
  ConsoleSessions,
  type AdmittedConsole,
  type ConsoleSessionLimits,
  type RunningConsole,
} from './console-sessions';

/** A kind whose targets are called `t1`, `t2` and so on, with a run of its own. */
interface FakeSession extends ConsoleSessionData {
  readonly run: number;
}

class FakeSocket extends EventEmitter {
  readyState = 1;
  readonly close = jest.fn((_code: number, _reason: string) => {
    this.readyState = 3;
  });

  /** A browser that is there answers at once. */
  ping(_data: unknown, _mask: unknown, callback: (error?: Error) => void) {
    callback();
    this.emit('pong');
  }
}

const granted = (userId: string): ConsoleAccessCheck => ({
  state: 'granted',
  identity: {
    userId,
    accountSessionId: '11111111-1111-4111-8111-111111111111',
  },
});

type ServeOptions = Parameters<ConsoleSessions<FakeSession>['serve']>[2];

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
  const onAdmission = jest.fn();
  const onRelease = jest.fn();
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
    onAdmission,
    onRelease,
    closeSocket: closeConsoleSocket,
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
  /** Mints a session and admits a browser of its user. */
  const admit = async (userId?: string, targetKey?: string) => {
    const { id } = await mint(userId, targetKey);
    const admitted = await sessions.admit(id, async (session) =>
      granted(session.userId),
    );
    if ('refused' in admitted) throw new Error('The browser was refused.');
    return admitted;
  };
  /** Serves an admitted session on a socket of its own. */
  const serve = (
    admitted: AdmittedConsole<FakeSession>,
    options: Partial<ServeOptions>,
  ) => {
    const socket = new FakeSocket();
    const onEnd = jest.fn();
    const failureOf = jest.fn((_error: unknown) => 'upstream_failed' as const);
    const ended = sessions.serve(admitted, socket as unknown as WebSocket, {
      prepare: async () => 'machine_stopped',
      failureOf,
      onEnd,
      ...options,
    });
    return { socket, ended, onEnd, failureOf };
  };
  /** Opens a console that runs until `finish`, or until its session ends it. `isStuck` is one that does not notice the latter. */
  const open = async (
    userId?: string,
    targetKey?: string,
    {
      isStuck = false,
      ...options
    }: Partial<ServeOptions> & {
      isStuck?: boolean;
    } = {},
  ) => {
    const admitted = await admit(userId, targetKey);
    let finish: (reason: ConsoleCloseReason) => void = () => undefined;
    const running: RunningConsole[] = [];
    const served = serve(admitted, {
      prepare: async () => (opened) => {
        running.push(opened);
        return new Promise((resolve, reject) => {
          finish = resolve;
          if (isStuck) return;
          opened.signal.addEventListener('abort', () =>
            reject(new Error('The console was cut off.')),
          );
        });
      },
      ...options,
    });
    await new Promise((resolve) => setImmediate(resolve));
    const [console] = running;
    if (!console) throw new Error('The console did not open.');
    return { ...admitted, ...served, console, finish };
  };
  return {
    sessions,
    limits,
    kind,
    onMint,
    onAdmission,
    onRelease,
    mint,
    admit,
    serve,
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

      expect(k.sessions.claim(id)?.session).toMatchObject({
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
      const { session: released } = await k.admit('alice', 't2');
      k.sessions.release(released);

      expect(k.sessions.claim(randomUUID())).toBeNull();
      expect(k.sessions.claim(expired.id)).toBeNull();
      expect(k.sessions.claim(released.id)).toBeNull();
    });
  });

  describe('admitting a browser', () => {
    it('hands out the session with the account, and asks about it again', async () => {
      const { id } = await k.mint();
      const check = jest.fn(async () => granted('alice'));

      const admitted = await k.sessions.admit(id, check);

      if ('refused' in admitted) throw new Error('The browser was refused.');
      expect(admitted.session.id).toBe(id);
      expect({ state: 'granted', identity: admitted.account }).toEqual(
        granted('alice'),
      );
      const { signal } = new AbortController();
      await admitted.reauthorize(signal);
      expect(check).toHaveBeenLastCalledWith(admitted.session, signal);
      // It counts when the console opens, or does not.
      expect(k.onAdmission).not.toHaveBeenCalled();
    });

    it.each([
      ['denied', 'refused', { state: 'refused' }],
      ['denied', 'refused', granted('bob')],
      ['unverified', 'unverified', { state: 'unreachable' }],
    ] satisfies [string, string, ConsoleAccessCheck][])(
      'answers %s, and uses the session up',
      async (refused, outcome, answer) => {
        const { id } = await k.mint('alice');

        expect(await k.sessions.admit(id, async () => answer)).toEqual({
          refused,
        });

        expect(k.sessions.list()).toEqual([]);
        expect(k.onAdmission.mock.calls).toEqual([
          [expect.objectContaining({ id }), outcome],
        ]);
      },
    );

    it('does not ask about a session that does not exist, or while its kind is off', async () => {
      const check = jest.fn(async () => granted('alice'));
      const { id } = await k.mint('alice');
      k.kind.enabled = false;

      expect(await k.sessions.admit(id, check)).toEqual({ refused: 'denied' });
      expect(await k.sessions.admit(id, check)).toEqual({ refused: 'denied' });

      expect(check).not.toHaveBeenCalled();
      expect(k.onAdmission).toHaveBeenLastCalledWith(null, 'refused');
    });

    it('refuses when its kind was turned off while it asked', async () => {
      const { id } = await k.mint('alice');

      const answer = await k.sessions.admit(id, async () => {
        k.kind.enabled = false;
        return granted('alice');
      });

      expect(answer).toEqual({ refused: 'denied' });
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
      const { console, ended, finish } = await k.open('alice', 't1');
      console.onEstablished();

      await jest.advanceTimersByTimeAsync(admitWindowMs);
      expect((await refusalOf(k.mint('bob', 't1'))).status).toBe(429);
      finish('closed');
      await ended;

      await expect(k.mint('bob', 't1')).resolves.toBeDefined();
    });

    it.each(['maxPerTarget', 'maxPerUser', 'maxSessions'] as const)(
      'does not open a console past %s, when it was lowered since the mint',
      async (name) => {
        await k.open('alice', 't1');
        const admitted = await k.admit('alice', 't1');
        const run = jest.fn();

        k.limits[name] = 1;
        const { socket, ended, onEnd } = k.serve(admitted, {
          prepare: async () => run,
        });

        expect(await ended).toBe('limit');
        expect(run).not.toHaveBeenCalled();
        expect(onEnd.mock.calls).toEqual([['limit', null]]);
        expect(socket.close).toHaveBeenCalledWith(1013, 'limit');
        expect(k.onAdmission).toHaveBeenLastCalledWith(
          admitted.session,
          'limit',
        );
      },
    );
  });

  describe('an open console', () => {
    it('tells how it went, once, when its session is gone and its socket closed', async () => {
      const exchange = { serve: jest.fn(), end: jest.fn() };
      const { session, socket, console, ended, finish, onEnd } = await k.open(
        'alice',
        't1',
        { exchange },
      );
      console.onEstablished();
      console.onBytes('to_browser', 5);
      console.onBytes('to_browser', 2);
      console.onBytes('to_guest', 3);
      await jest.advanceTimersByTimeAsync(4_000);
      finish('machine_stopped');

      expect(await ended).toBe('machine_stopped');
      expect(onEnd.mock.calls).toEqual([
        [
          'machine_stopped',
          {
            established: true,
            durationMs: 4_000,
            bytesToBrowser: 7,
            bytesToGuest: 3,
          },
        ],
      ]);
      expect(k.onAdmission.mock.calls).toEqual([[session, 'admitted']]);
      expect(k.onRelease.mock.calls).toEqual([[session]]);
      expect(k.sessions.list()).toEqual([]);
      expect(exchange.end.mock.calls).toEqual([['machine_stopped']]);
      expect(socket.close.mock.calls).toEqual([[1000, 'machine_stopped']]);
      // The browser hears from the exchange first, over a socket that is still open.
      expect(exchange.end.mock.invocationCallOrder[0]).toBeLessThan(
        socket.close.mock.invocationCallOrder[0] ?? 0,
      );
      // An error after the close frame does not end the process.
      expect(socket.emit('error', new Error('reset'))).toBe(true);
    });

    it('does not open for a reason of its kind', async () => {
      const admitted = await k.admit();
      const { socket, ended, onEnd } = k.serve(admitted, {
        prepare: async () => 'workflow',
      });

      expect(await ended).toBe('workflow');
      expect(onEnd.mock.calls).toEqual([['workflow', null]]);
      expect(socket.close.mock.calls).toEqual([[1000, 'workflow']]);
      expect(k.onAdmission.mock.calls).toEqual([[admitted.session, 'refused']]);
      expect(k.sessions.list()).toEqual([]);
    });

    it('does not open when it was ended meanwhile, whatever its kind says', async () => {
      const run = jest.fn();
      const { ended, failureOf } = k.serve(await k.admit('alice'), {
        prepare: async () => {
          k.sessions.revokeForUsers(['alice']);
          return run;
        },
      });

      expect(await ended).toBe('revoked');
      expect(run).not.toHaveBeenCalled();
      expect(failureOf).not.toHaveBeenCalled();
    });

    it('lets its kind name a failure, before it opened and after', async () => {
      const failure = new Error('No route to the machine.');
      const unopened = k.serve(await k.admit(), {
        prepare: () => Promise.reject(failure),
      });
      const opened = k.serve(await k.admit(), {
        prepare: async () => () => Promise.reject(failure),
      });

      for (const { ended, failureOf } of [unopened, opened]) {
        expect(await ended).toBe('upstream_failed');
        expect(failureOf.mock.calls).toEqual([[failure]]);
      }
      expect(unopened.onEnd).toHaveBeenCalledWith('upstream_failed', null);
      expect(opened.onEnd).toHaveBeenCalledWith(
        'upstream_failed',
        expect.objectContaining({ established: false }),
      );
    });

    it('ends when it is not set up within 10 seconds', async () => {
      const { socket, ended, failureOf } = await k.open();

      await jest.advanceTimersByTimeAsync(9_999);
      expect(socket.close).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);

      expect(await ended).toBe('upstream_failed');
      expect(failureOf).not.toHaveBeenCalled();
      expect(socket.close.mock.calls).toEqual([[1011, 'upstream_failed']]);
    });

    it('waits longer for a person who signs in', async () => {
      const { socket } = await k.open('alice', 't1', {
        exchange: { serve: jest.fn(), end: jest.fn() },
      });

      await jest.advanceTimersByTimeAsync(60_000);

      expect(socket.close).not.toHaveBeenCalled();
    });

    it.each([
      ['idle', 'idleMs'],
      ['expired', 'lifetimeMs'],
    ] as const)('ends as %s after its %s', async (reason, name) => {
      k.limits[name] = 5_000;
      const { ended } = await k.open();

      await jest.advanceTimersByTimeAsync(5_000);

      expect(await ended).toBe(reason);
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
      expect(await open.ended).toBe('machine_stopped');
      expect(open.socket.close.mock.calls).toEqual([[1000, 'machine_stopped']]);
      expect(elsewhere.controller.signal.aborted).toBe(false);
      expect(k.sessions.claim(pending.id)).toBeNull();
    });

    it('reaches a session that was claimed and has not opened yet', async () => {
      const admitted = await k.admit('alice');

      k.sessions.revokeForUsers(['alice']);

      expect(await k.serve(admitted, {}).ended).toBe('revoked');
    });

    it('forgets unopened sessions and leaves open consoles alone', async () => {
      const open = await k.open('alice', 't1');
      const pending = await k.mint('alice', 't1');

      k.sessions.forgetPending(({ targetKey }) => targetKey === 't1');

      expect(open.controller.signal.aborted).toBe(false);
      expect(k.sessions.claim(pending.id)).toBeNull();
    });

    it('closes the consoles of the users it is given, or of everyone', async () => {
      const alice = await k.open('alice', 't1');
      const bob = await k.open('bob', 't1');

      expect(k.sessions.revokeForUsers(['alice', 'nobody'])).toBe(1);
      expect(await alice.ended).toBe('revoked');
      expect(bob.controller.signal.aborted).toBe(false);
      k.sessions.revokeForUsers(null);

      expect(await bob.ended).toBe('revoked');
    });
  });

  it('names every target with a console once', async () => {
    await k.open('alice', 't1');
    await k.open('bob', 't1');
    await k.open('alice', 't2');
    await k.mint('carol', 't3');

    expect(k.sessions.openTargets().map(({ targetKey }) => targetKey)).toEqual([
      't1',
      't2',
    ]);
    expect(k.sessions.list()).toHaveLength(4);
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
      const { controller, finish } = await k.open('alice', 't1', {
        isStuck: true,
      });
      const pending = await k.mint('bob', 't2');

      const shutdown = k.sessions.shutdown();

      expect(controller.signal.reason).toBe('closed');
      expect(k.sessions.claim(pending.id)).toBeNull();
      expect(await settled(shutdown)).toBe(false);
      finish('closed');
      await shutdown;
    });

    it('goes on after 10 seconds without them', async () => {
      await k.open('alice', 't1', { isStuck: true });

      const shutdown = k.sessions.shutdown();
      jest.advanceTimersByTime(9_999);
      expect(await settled(shutdown)).toBe(false);
      jest.advanceTimersByTime(1);

      await shutdown;
    });
  });
});

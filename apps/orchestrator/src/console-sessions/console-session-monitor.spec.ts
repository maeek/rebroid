import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { WebSocket } from '@fastify/websocket';
import { closeConsoleSocket } from './console-close-reasons';
import {
  monitorConsoleSession,
  type ConsoleAccessCheck,
  type ConsoleAccount,
} from './console-session-monitor';

const identity: ConsoleAccount = {
  userId: 'alice',
  accountSessionId: '11111111-1111-4111-8111-111111111111',
};
const granted: ConsoleAccessCheck = { state: 'granted', identity };
const refused: ConsoleAccessCheck = { state: 'refused' };
const unreachable: ConsoleAccessCheck = { state: 'unreachable' };
const timings = {
  setupMs: 10_000_000,
  recheckMs: 10_000,
  unverifiedMs: 60_000,
  idleMs: null,
  lifetimeMs: null,
};

/** The last answer repeats. */
const setup = (...answers: ConsoleAccessCheck[]) => {
  const socket = Object.assign(new EventEmitter(), {
    readyState: 1,
    ping: (
      _data: unknown,
      _mask: unknown,
      callback?: (error?: Error) => void,
    ) => callback?.(),
    close: vi.fn(),
  });
  const controller = new AbortController();
  const reauthorize = vi.fn(() =>
    Promise.resolve(
      answers.length > 1 ? (answers.shift() ?? granted) : answers[0],
    ),
  );
  const monitor = monitorConsoleSession(
    socket as unknown as WebSocket,
    controller,
    identity,
    reauthorize,
    timings,
    closeConsoleSocket,
  );
  return { socket, controller, reauthorize, monitor };
};

type Monitored = ReturnType<typeof setup>;

/** Passes whole check intervals, with a sign of the browser before each check. */
const checks = async (
  monitored: Monitored,
  count: number,
  sign: (monitored: Monitored) => void = ({ socket }) => socket.emit('pong'),
) => {
  for (let check = 0; check < count; check += 1) {
    sign(monitored);
    await vi.advanceTimersByTimeAsync(timings.recheckMs);
  }
};

describe('monitorConsoleSession', () => {
  beforeEach(() => vi.useFakeTimers());

  describe('the check against web', () => {
    it.each([
      ['refuses', refused],
      [
        'answers with another account',
        { state: 'granted', identity: { ...identity, userId: 'mallory' } },
      ],
      [
        'answers with another session of the account',
        {
          state: 'granted',
          identity: {
            ...identity,
            accountSessionId: '22222222-2222-4222-8222-222222222222',
          },
        },
      ],
    ] satisfies [string, ConsoleAccessCheck][])(
      'closes as revoked at once when web %s',
      async (_name, answer) => {
        const monitored = setup(answer);

        await checks(monitored, 1);

        expect(monitored.controller.signal.reason).toBe('revoked');
        expect(monitored.reauthorize).toHaveBeenCalledTimes(1);
        monitored.monitor.dispose();
      },
    );

    it('keeps asking an unreachable web app, and closes as unverified a minute after the last good answer', async () => {
      const monitored = setup(granted, unreachable);

      await checks(monitored, 6);
      expect(monitored.controller.signal.aborted).toBe(false);
      expect(monitored.reauthorize).toHaveBeenCalledTimes(6);
      await checks(monitored, 1);

      expect(monitored.controller.signal.reason).toBe('unverified');
      expect(monitored.socket.close).toHaveBeenCalledWith(1013, 'unverified');
      monitored.monitor.dispose();
    });

    it('starts the minute again with every good answer', async () => {
      const outage = Array<ConsoleAccessCheck>(4).fill(unreachable);
      const monitored = setup(...outage, granted, ...outage, granted);

      await checks(monitored, 20);

      expect(monitored.controller.signal.aborted).toBe(false);
      monitored.monitor.dispose();
    });

    it('closes as revoked when web refuses after it could not be reached', async () => {
      const monitored = setup(unreachable, refused);

      await checks(monitored, 2);

      expect(monitored.controller.signal.reason).toBe('revoked');
      monitored.monitor.dispose();
    });
  });

  describe('the heartbeat', () => {
    it.each([
      ['pongs', ({ socket }: Monitored) => socket.emit('pong')],
      ['messages', ({ socket }: Monitored) => socket.emit('message')],
      ['bytes that drain', ({ monitor }: Monitored) => monitor.onDrained()],
    ])('takes %s as a sign of the browser', async (_name, sign) => {
      const monitored = setup(granted);

      await checks(monitored, 10, sign);

      expect(monitored.controller.signal.aborted).toBe(false);
      monitored.monitor.dispose();
    });

    it('closes after two checks in a row without any sign, not one', async () => {
      const monitored = setup(granted);

      await checks(monitored, 1);
      await checks(monitored, 1, () => undefined);
      await checks(monitored, 1);
      await checks(monitored, 1, () => undefined);
      expect(monitored.controller.signal.aborted).toBe(false);
      await checks(monitored, 1, () => undefined);

      expect(monitored.controller.signal.reason).toBe('closed');
      monitored.monitor.dispose();
    });
  });
});

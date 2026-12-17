import { EventEmitter } from 'node:events';
import type { WebSocket } from '@fastify/websocket';
import type { ConsoleIdentity } from './console-authorization.client';
import {
  consoleRecheckRetryMs,
  monitorConsoleSession,
} from './console-session-monitor';

const identity: ConsoleIdentity = {
  userId: 'alice',
  accountSessionId: '11111111-1111-4111-8111-111111111111',
  capabilities: { control: true, clipboard: false },
};
const timings = {
  setupMs: 60_000,
  recheckMs: 10_000,
  idleMs: 600_000,
  lifetimeMs: 600_000,
};

const setup = (answers: (ConsoleIdentity | null)[]) => {
  const socket = Object.assign(new EventEmitter(), {
    readyState: 1,
    ping: (
      _data: unknown,
      _mask: unknown,
      callback?: (error?: Error) => void,
    ) => callback?.(),
    close: jest.fn(),
  });
  const controller = new AbortController();
  const reauthorize = jest.fn(() => Promise.resolve(answers.shift() ?? null));
  const monitor = monitorConsoleSession(
    socket as unknown as WebSocket,
    controller,
    {
      userId: identity.userId,
      accountSessionId: identity.accountSessionId,
      capabilities: identity.capabilities,
    },
    reauthorize,
    timings,
  );
  const pong = () => socket.emit('pong');
  return { controller, reauthorize, monitor, pong };
};

describe('monitorConsoleSession recheck', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('keeps the console when one answer is missing and the next one is fine', async () => {
    const { controller, reauthorize, monitor, pong } = setup([null, identity]);

    await jest.advanceTimersByTimeAsync(timings.recheckMs);
    pong();
    await jest.advanceTimersByTimeAsync(consoleRecheckRetryMs);

    expect(reauthorize).toHaveBeenCalledTimes(2);
    expect(controller.signal.aborted).toBe(false);
    monitor.dispose();
  });

  it('closes as revoked when the retry is refused as well', async () => {
    const { controller, monitor } = setup([null, null]);

    await jest.advanceTimersByTimeAsync(
      timings.recheckMs + consoleRecheckRetryMs,
    );

    expect(controller.signal.reason).toBe('revoked');
    monitor.dispose();
  });

  it('closes at once, without a retry, when web answers with another account', async () => {
    const { controller, reauthorize, monitor } = setup([
      { ...identity, userId: 'mallory' },
    ]);

    await jest.advanceTimersByTimeAsync(timings.recheckMs);

    expect(controller.signal.reason).toBe('revoked');
    expect(reauthorize).toHaveBeenCalledTimes(1);
    monitor.dispose();
  });
});

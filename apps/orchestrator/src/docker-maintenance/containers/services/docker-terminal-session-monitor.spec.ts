import type { WebSocket } from '@fastify/websocket';
import { EventEmitter } from 'node:events';
import { monitorDockerTerminalSession } from './docker-terminal-session-monitor';

const identity = { userId: 'user-1', accountSessionId: 'session-1' };

function setup() {
  const socket = Object.assign(new EventEmitter(), {
    readyState: 1,
    close: jest.fn(() => {
      socket.readyState = 2;
    }),
    // Answers every ping unless a test stops the heartbeat.
    answerPings: true,
    ping: jest.fn(
      (_data: unknown, _mask: unknown, callback: (error?: Error) => void) => {
        callback();
        if (socket.answerPings) queueMicrotask(() => socket.emit('pong'));
      },
    ),
  });
  const controller = new AbortController();
  const reauthorize = jest.fn().mockResolvedValue(identity);
  const monitor = monitorDockerTerminalSession(
    socket as unknown as WebSocket,
    controller,
    identity,
    reauthorize,
  );
  return { socket, controller, reauthorize, monitor };
}

describe(monitorDockerTerminalSession.name, () => {
  beforeEach(() =>
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }),
  );
  afterEach(() => jest.useRealTimers());

  it('closes a session that does not start streaming within the setup time', async () => {
    const { socket, controller, monitor } = setup();
    await jest.advanceTimersByTimeAsync(8_000);

    expect(controller.signal.reason).toBe('setup_timeout');
    expect(socket.close).toHaveBeenCalledWith(
      1011,
      'Terminal setup timed out.',
    );
    monitor.dispose();
  });

  it('treats a message before streaming starts as a protocol error', () => {
    const { socket, controller, monitor } = setup();
    socket.emit('message', Buffer.from('early'));

    expect(controller.signal.reason).toBe('protocol_error');
    expect(socket.close).toHaveBeenCalledWith(1000, 'Terminal session closed.');
    monitor.dispose();
  });

  it('re-authorizes the identity every 5 seconds and revokes on a change', async () => {
    const { socket, controller, reauthorize, monitor } = setup();
    monitor.startStreaming();
    await jest.advanceTimersByTimeAsync(5_000);
    expect(reauthorize).toHaveBeenCalledTimes(1);
    expect(reauthorize).toHaveBeenCalledWith(controller.signal);
    expect(controller.signal.aborted).toBe(false);

    reauthorize.mockResolvedValueOnce({
      ...identity,
      accountSessionId: 'session-2',
    });
    await jest.advanceTimersByTimeAsync(5_000);

    expect(reauthorize).toHaveBeenCalledTimes(2);
    expect(controller.signal.reason).toBe('revoked');
    expect(socket.close).toHaveBeenCalledWith(
      1008,
      'Terminal access was revoked.',
    );
    monitor.dispose();
  });

  it('revokes when re-authorization fails or finds no identity', async () => {
    const failed = setup();
    failed.monitor.startStreaming();
    failed.reauthorize.mockRejectedValueOnce(new Error('web unavailable'));
    await jest.advanceTimersByTimeAsync(5_000);
    expect(failed.controller.signal.reason).toBe('revoked');
    failed.monitor.dispose();

    const missing = setup();
    missing.monitor.startStreaming();
    missing.reauthorize.mockResolvedValueOnce(null);
    await jest.advanceTimersByTimeAsync(5_000);
    expect(missing.controller.signal.reason).toBe('revoked');
    missing.monitor.dispose();
  });

  it('does not overlap re-authorization checks', async () => {
    const { reauthorize, controller, monitor } = setup();
    monitor.startStreaming();
    let release!: (value: typeof identity) => void;
    reauthorize.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await jest.advanceTimersByTimeAsync(15_000);
    expect(reauthorize).toHaveBeenCalledTimes(1);

    release(identity);
    await jest.advanceTimersByTimeAsync(5_000);
    expect(reauthorize).toHaveBeenCalledTimes(2);
    expect(controller.signal.aborted).toBe(false);
    monitor.dispose();
  });

  it('disconnects when a ping goes unanswered until the next check', async () => {
    const { socket, controller, monitor } = setup();
    monitor.startStreaming();
    socket.answerPings = false;
    await jest.advanceTimersByTimeAsync(5_000);
    expect(controller.signal.aborted).toBe(false);

    await jest.advanceTimersByTimeAsync(5_000);
    expect(controller.signal.reason).toBe('disconnected');
    monitor.dispose();
  });

  it('extends the idle timeout on input and ends the session at its lifetime', async () => {
    const { socket, controller, monitor } = setup();
    monitor.startStreaming();
    for (let minute = 0; minute < 29; minute++) {
      await jest.advanceTimersByTimeAsync(60_000);
      monitor.onInput();
    }
    expect(controller.signal.aborted).toBe(false);

    await jest.advanceTimersByTimeAsync(60_000);
    expect(controller.signal.reason).toBe('session_timeout');
    expect(socket.close).toHaveBeenCalledWith(
      1000,
      'Terminal session timed out.',
    );
    monitor.dispose();
  });

  it('ends an idle session after five minutes without input', async () => {
    const { controller, monitor } = setup();
    monitor.startStreaming();
    await jest.advanceTimersByTimeAsync(5 * 60_000);

    expect(controller.signal.reason).toBe('idle_timeout');
    monitor.dispose();
  });

  it('stops all timers and listeners when disposed', async () => {
    const { socket, controller, reauthorize, monitor } = setup();
    monitor.dispose();
    socket.emit('message', Buffer.from('late'));
    socket.emit('close');
    await jest.advanceTimersByTimeAsync(60 * 60_000);

    expect(controller.signal.aborted).toBe(false);
    expect(reauthorize).not.toHaveBeenCalled();
    expect(socket.close).not.toHaveBeenCalled();
  });
});

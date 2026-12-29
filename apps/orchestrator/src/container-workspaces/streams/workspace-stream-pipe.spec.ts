import { consoleQueueLimits } from '../../console-sessions/console-queue-limit';
import { FakeSocket } from './testing/fake-socket';
import type { StreamGate } from './workspace-screen-holds';
import { runStreamPipe, streamPipeLimits } from './workspace-stream-pipe';

const settle = async (turns = 10) => {
  for (let turn = 0; turn < turns; turn += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

const openGate: StreamGate = {
  pass: (message) => message,
  onFreed: () => () => undefined,
};

const start = ({ isAborted = false, readyState = 1, gate = openGate } = {}) => {
  const browser = new FakeSocket();
  const workspace = new FakeSocket();
  browser.pause();
  workspace.pause();
  workspace.readyState = readyState;
  const controller = new AbortController();
  if (isAborted) controller.abort('revoked');
  const paused: number[] = [];
  const bytes = { to_browser: 0, to_workspace: 0 };
  let reason: string | undefined;
  const ended = runStreamPipe({
    browser: browser.webSocket,
    workspace: workspace.webSocket,
    signal: controller.signal,
    gate,
    onInput: () => undefined,
    onBytes: (direction, count) => {
      bytes[direction] += count;
    },
    onDrained: () => undefined,
    onPaused: (durationMs) => paused.push(durationMs),
  }).then((value) => {
    reason = value;
  });
  return {
    browser,
    workspace,
    controller,
    paused,
    bytes,
    ended,
    reason: () => reason,
  };
};

const picture = Buffer.alloc(consoleQueueLimits.minBytes);

beforeEach(() => {
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
});
afterEach(() => jest.useRealTimers());

it('passes messages on in order, one for one', async () => {
  const { browser, workspace, bytes } = start();
  workspace.receive('one', false);
  workspace.receive('two');
  browser.receive('three', false);
  await settle();
  expect(browser.sent).toEqual([
    { data: 'one', isBinary: false },
    { data: 'two', isBinary: true },
  ]);
  expect(workspace.sent).toEqual([{ data: 'three', isBinary: false }]);
  expect(bytes).toEqual({ to_browser: 6, to_workspace: 5 });
});

it('pauses the workspace while the browser is slow', async () => {
  const { browser, workspace, paused, reason } = start();
  browser.holdsSends = true;
  workspace.receive(picture);
  expect(workspace.isPaused).toBe(false);
  workspace.receive(picture);
  expect(workspace.isPaused).toBe(true);
  workspace.receive('later');
  expect(browser.sent).toHaveLength(2);

  await jest.advanceTimersByTimeAsync(500);
  browser.flush();
  expect(workspace.isPaused).toBe(false);
  expect(browser.sent).toHaveLength(3);
  expect(paused).toEqual([500]);
  expect(reason()).toBeUndefined();
});

it('ends when the browser takes nothing for too long', async () => {
  const { browser, workspace, ended, paused, reason } = start();
  browser.holdsSends = true;
  workspace.receive(picture);
  workspace.receive(picture);
  await jest.advanceTimersByTimeAsync(streamPipeLimits.slowBrowserMs - 1);
  expect(reason()).toBeUndefined();
  await jest.advanceTimersByTimeAsync(1);
  await ended;
  expect(reason()).toBe('slow_client');
  expect(workspace.readyState).toBe(3);
  expect(paused).toEqual([streamPipeLimits.slowBrowserMs]);
});

it('pauses the browser while the workspace is slow, and ends when it stays so', async () => {
  const { browser, workspace, reason } = start();
  const paste = Buffer.alloc(streamPipeLimits.workspaceQueueBytes + 1);
  workspace.holdsSends = true;
  browser.receive(paste);
  expect(browser.isPaused).toBe(true);
  workspace.flush();
  expect(browser.isPaused).toBe(false);

  browser.receive(paste);
  await jest.advanceTimersByTimeAsync(streamPipeLimits.slowWorkspaceMs);
  await settle();
  expect(reason()).toBe('upstream_failed');
});

it.each<[string, string, (pipe: ReturnType<typeof start>) => void]>([
  [
    'the workspace closes',
    'upstream_failed',
    ({ workspace }) => workspace.terminate(),
  ],
  [
    'the workspace takes no message',
    'upstream_failed',
    ({ browser, workspace }) => {
      workspace.holdsSends = true;
      browser.receive('input');
      workspace.flush(new Error('It is gone.'));
    },
  ],
  [
    'the browser takes no message',
    'closed',
    ({ browser, workspace }) => {
      browser.holdsSends = true;
      workspace.receive('picture');
      browser.flush(new Error('It is gone.'));
    },
  ],
  ['it is told to', 'idle', ({ controller }) => controller.abort('idle')],
])('ends when %s', async (_what, reason, happen) => {
  const pipe = start();
  happen(pipe);
  await pipe.ended;
  expect(pipe.reason()).toBe(reason);
  expect(pipe.workspace.readyState).toBe(3);
  // Whoever owns the browser's connection closes it.
  expect(pipe.browser.readyState).toBe(1);
});

it('ends at once when it is over before it begins', async () => {
  const revoked = start({ isAborted: true });
  const gone = start({ readyState: 3 });
  await Promise.all([revoked.ended, gone.ended]);
  expect(revoked.reason()).toBe('revoked');
  expect(revoked.workspace.readyState).toBe(3);
  expect(gone.reason()).toBe('upstream_failed');
});

it('sends what the gate leaves of a text, and what it frees later', async () => {
  let free: (message: string) => void = () => undefined;
  const stopped = jest.fn();
  const { browser, workspace, controller, ended } = start({
    gate: {
      pass: (message) => (message.toString() === 'r' ? null : 'changed'),
      onFreed: (send) => {
        free = send;
        return stopped;
      },
    },
  });
  browser.receive('r', false);
  browser.receive('text', false);
  browser.receive('r', true);
  free('later');
  await settle();
  expect(workspace.sent).toEqual([
    { data: 'changed', isBinary: false },
    { data: 'r', isBinary: true },
    { data: 'later', isBinary: false },
  ]);
  controller.abort('closed');
  await ended;
  expect(stopped).toHaveBeenCalledTimes(1);
});

import { it, expect } from 'vitest';
import { parseKeyCombination } from '@rebroid/core/automation/key-combination';
import type { WorkspaceInput } from '@rebroid/core/contracts/workspace-input';
import {
  StreamRelayError,
  type StreamRelayErrorCode,
} from '../../stream-relay/contracts/stream-relay.port';
import { FakeStreamRelay } from '../streams/testing/fake-stream-relay';
import type { LiveWorkspace } from '../streams/workspace-stream-targets';
import { RunScreen } from './run-screen';

const address = '10.213.0.2';

const pngOf = (width: number, height: number) => {
  const png = Buffer.alloc(24);
  png.write('89504e470d0a1a0a', 'hex');
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  return png;
};

const liveOf = (containerId = 'one'): LiveWorkspace => ({
  run: {
    containerId,
    startedAt: '2026-12-29T10:00:00Z',
    offers: { clipboard: true, uploads: true, downloads: true },
    servesHome: true,
  },
  target: { address, masterToken: 'master' },
  inputToken: 'input',
  timeZone: 'Etc/UTC',
  ownerUserId: 'owner',
  isLockedDown: false,
});

const setup = () => {
  const relay = new FakeStreamRelay();
  relay.screens.set(address, pngOf(1280, 720));
  const holds: string[] = [];
  const world = { live: liveOf() as LiveWorkspace | null, isOver: false };
  const screen = new RunScreen({
    relay,
    findLive: async () => world.live,
    hold: async ({ run }) => {
      holds.push(`hold ${run.containerId}`);
      return {
        isOver: () => world.isOver,
        release: async () => {
          holds.push(`release ${run.containerId}`);
        },
      };
    },
  });
  const inputs = () => relay.inputs.map(({ input }) => input);
  const failWith = (code: StreamRelayErrorCode, from = 0) => {
    let sent = 0;
    relay.beforeInput = () => {
      sent += 1;
      if (sent > from) throw new StreamRelayError(code);
    };
  };
  return { relay, holds, world, screen, inputs, failWith };
};

const combination = (keys: string) => parseKeyCombination(keys)!;

it('shows the screen and its size, and names the run of the workspace', async () => {
  const { relay, screen } = setup();
  expect(screen.screen.identity()).toBe('no-screen');
  await expect(screen.screen.capture()).resolves.toMatchObject({
    mimeType: 'image/png',
    dataUrl: `data:image/png;base64,${pngOf(1280, 720).toString('base64')}`,
  });
  expect(screen.screen.identity()).toBe('one|2026-12-29T10:00:00Z');
  await expect(screen.pointer.size()).resolves.toEqual({
    width: 1280,
    height: 720,
  });
  relay.screens.set(address, pngOf(800, 600));
  await expect(screen.pointer.size()).resolves.toEqual({
    width: 800,
    height: 600,
  });
  relay.screens.set(address, Buffer.from('no picture'));
  await expect(screen.pointer.size()).rejects.toMatchObject({
    outcome: 'failed',
  });
});

it('clicks, scrolls and presses keys with the token for input', async () => {
  const { relay, screen, inputs } = setup();
  const at = { x: 3, y: 4 };
  await screen.pointer.tap(3, 4);
  await screen.desktopInput.click({ ...at, button: 'left', clicks: 2 });
  await screen.desktopInput.click({ ...at, button: 'right', clicks: 2 });
  await screen.desktopInput.scroll({ ...at, direction: 'up', notches: 3 });
  await screen.desktopInput.press(combination('Ctrl+Z'), 2);
  const right = { kind: 'click', ...at, button: 'right', clicks: 1 };
  const undo = {
    kind: 'press',
    modifiers: ['ControlLeft'],
    key: { character: 'z' },
  };
  expect(inputs()).toEqual([
    { kind: 'click', ...at, button: 'left', clicks: 1 },
    { kind: 'click', ...at, button: 'left', clicks: 2 },
    right,
    right,
    { kind: 'scroll', ...at, direction: 'up', notches: 3 },
    undo,
    undo,
  ]);
  expect(relay.inputs[0]).toMatchObject({ address, token: 'input' });
});

it('does not press a switcher several times, which would lead back', async () => {
  const { screen, inputs } = setup();
  await expect(
    screen.desktopInput.press(combination('Alt+Tab'), 2),
  ).rejects.toMatchObject({ outcome: 'unsupported' });
  await screen.desktopInput.press(combination('Alt+Tab'), 1);
  expect(inputs()).toHaveLength(1);
});

it('types a long text in parts without cutting a character', async () => {
  const { screen, inputs } = setup();
  const text = `${'a'.repeat(99)}😀b\r\nc`;
  await screen.text.type(text);
  expect(inputs()).toEqual([
    { kind: 'type', text: 'a'.repeat(99) },
    { kind: 'type', text: '😀b\nc' },
  ]);
});

it('drags with the button held, and lets go of it after a failure', async () => {
  const { screen, inputs, relay } = setup();
  const drag = { x1: 0, y1: 0, x2: 10, y2: 20, durationMs: 100 };
  await screen.pointer.swipe(drag);
  expect(inputs()).toEqual([
    { kind: 'move', x: 0, y: 0 },
    { kind: 'hold' },
    { kind: 'move', x: 5, y: 10 },
    { kind: 'move', x: 10, y: 20 },
    { kind: 'release' },
  ]);

  relay.inputs.length = 0;
  relay.beforeInput = (input: WorkspaceInput) => {
    if (input.kind === 'move' && input.x === 5)
      throw new StreamRelayError('timeout');
  };
  await expect(screen.pointer.swipe(drag)).rejects.toMatchObject({
    outcome: 'uncertain',
  });
  expect(inputs().at(-1)).toEqual({ kind: 'release' });
});

it.each([
  ['busy', 'failed'],
  ['target_unreachable', 'failed'],
  ['not_found', 'unsupported'],
  ['timeout', 'uncertain'],
  ['unavailable', 'uncertain'],
  ['upstream_refused', 'uncertain'],
] as const)('says after %s that the input is %s', async (code, outcome) => {
  const { screen, failWith } = setup();
  failWith(code);
  await expect(screen.pointer.tap(1, 1)).rejects.toMatchObject({ outcome });
});

it('says that a part was done when a later input is refused', async () => {
  const { screen, failWith } = setup();
  failWith('busy', 1);
  await expect(screen.text.type('a'.repeat(150))).rejects.toMatchObject({
    outcome: 'uncertain',
    message: expect.stringContaining('Part of it was done before.') as string,
  });
});

it('needs a container that runs and was started with a token for input', async () => {
  const { screen, world, inputs } = setup();
  world.live = { ...liveOf(), inputToken: null };
  await expect(screen.pointer.tap(1, 1)).rejects.toMatchObject({
    outcome: 'unsupported',
  });
  await expect(screen.screen.capture()).resolves.toBeDefined();
  world.live = null;
  await expect(screen.pointer.tap(1, 1)).rejects.toMatchObject({
    outcome: 'failed',
  });
  expect(inputs()).toEqual([]);
});

it('keeps people from the screen until the run ends, also after a new start', async () => {
  const { screen, world, holds } = setup();
  await screen.pointer.tap(1, 1);
  await screen.pointer.tap(1, 1);
  world.live = liveOf('two');
  await screen.pointer.tap(1, 1);
  await screen.release();
  expect(holds).toEqual(['hold one', 'release one', 'hold two', 'release two']);
  await expect(screen.pointer.tap(1, 1)).rejects.toMatchObject({
    message: expect.stringContaining('the run is over') as string,
  });
  expect(holds.slice(-2)).toEqual(['hold two', 'release two']);
});

it('takes the screen again when its hold ended although the container runs', async () => {
  const { screen, world, holds } = setup();
  await screen.pointer.tap(1, 1);
  world.isOver = true;
  await screen.pointer.tap(1, 1);
  expect(holds).toEqual(['hold one', 'release one', 'hold one']);
});

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import { Logger } from '@nestjs/common';
import { parseKeyCombination } from '@rebroid/core/automation/key-combination';
import { qemuKeycode } from '@rebroid/rfb';
import type { FakeRfbServer } from '@rebroid/rfb/testing';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import {
  consoleMachines,
  openConsoleWorld,
  type ConsoleWorld,
} from '../testing/console-world';
import { RunConsole } from './run-console';
import { shortenDelays } from '../../../../../test/shorten-timers';

const [seedA, seedB] = seedHosts(['a', 'b']);
const ref = consoleMachines.web;

const pointerEvents = (server: FakeRfbServer) =>
  server.messages.flatMap((message) =>
    message.type === 'pointerEvent'
      ? [[message.x, message.y, message.buttons]]
      : [],
  );
const keyEvents = (server: FakeRfbServer) =>
  server.messages.flatMap((message) =>
    message.type === 'qemuExtendedKeyEvent'
      ? [`${message.down ? '+' : '-'}${message.keycode}`]
      : [],
  );
/** What `+Code -Code` looks like on the wire. */
const keys = (words: string) =>
  words
    .split(' ')
    .map((word) => `${word[0]}${qemuKeycode(word.slice(1)) ?? word}`);
const combination = (text: string) => {
  const parsed = parseKeyCombination(text);
  if (!parsed) throw new Error(`"${text}" is not a combination.`);
  return parsed;
};

describe('the console of a run', () => {
  let world: ConsoleWorld;
  let server: FakeRfbServer;
  let run: RunConsole;
  let isPaused: boolean;

  beforeAll(() => Logger.overrideLogger(false));

  beforeEach(async () => {
    world = await openConsoleWorld(
      new InMemoryLibvirt([
        { id: 'a', kind: 'local', seed: seedA },
        { id: 'b', kind: 'local', seed: seedB },
      ]),
    );
    server = world.rfb.serverOf(ref, {
      qemuLike: true,
      width: 1024,
      height: 768,
    });
    isPaused = false;
    run = newRun();
  });

  afterEach(async () => {
    await run.release();
    await world.close();
  });

  const newRun = () =>
    new RunConsole({
      ref,
      consoles: world.automation,
      blockViewers: () => world.automationState.blockForRun(ref),
      layoutOf: () => world.world.metadata.keyboardLayoutOf(ref),
      isPaused: () => isPaused,
    });
  const viewersAre = () => world.automationState.viewOf(ref).viewerInput;
  const stopMachine = async () => {
    world.fake.forceOffMachine(ref.hostId, ref.uuid);
    await world.flush();
  };
  const startMachine = async () => {
    world.fake.startMachine(ref.hostId, ref.uuid);
    await world.flush();
  };

  it('leaves viewers alone when it cannot be opened, and says what is missing', async () => {
    world.fake.changeLiveConsole(ref.hostId, ref.uuid, { vnc: 'tcp' });

    await expect(run.screen.capture()).rejects.toMatchObject({
      outcome: 'failed',
      message: expect.stringContaining('shut down and started'),
    });
    expect(viewersAre()).toBe('allow');
  });

  describe('input', () => {
    it('taps, double-clicks and scrolls with the buttons a VNC server knows', async () => {
      shortenDelays();
      await run.pointer.tap(10, 20);
      await run.desktopInput.click({ x: 5, y: 6, button: 'right', clicks: 2 });
      await run.desktopInput.scroll({
        x: 7,
        y: 8,
        direction: 'down',
        notches: 2,
      });
      await world.flush();

      expect(pointerEvents(server)).toEqual([
        [10, 20, 0],
        [10, 20, 1],
        [10, 20, 0],
        [5, 6, 0],
        [5, 6, 4],
        [5, 6, 0],
        [5, 6, 4],
        [5, 6, 0],
        [7, 8, 0],
        [7, 8, 16],
        [7, 8, 0],
        [7, 8, 16],
        [7, 8, 0],
      ]);
    });

    it('names the characters that the machine cannot take, and types none of the text', async () => {
      await expect(run.text.type('ok 漢')).rejects.toMatchObject({
        outcome: 'unsupported',
        message: expect.stringContaining('no key for 漢'),
      });
      expect(keyEvents(server)).toEqual([]);
    });

    it('presses a digit on its own where the layout has it', async () => {
      await world.world.metadata.setKeyboardLayout(
        { userId: 'alice', scope: 'owner' },
        ref,
        'fr',
      );
      await run.desktopInput.press(combination('5'), 1);
      await run.desktopInput.press(combination('Ctrl+1'), 1);
      await world.flush();

      expect(keyEvents(server)).toEqual(
        keys(
          '+ShiftLeft +Digit5 -Digit5 -ShiftLeft +ControlLeft +Digit1 -Digit1 -ControlLeft',
        ),
      );
    });

    it('reports a clipboard that the guest does not share', async () => {
      world.fake.changeLiveConsole(ref.hostId, ref.uuid, {
        clipboard: 'agent-disconnected',
      });
      await expect(run.clipboard.read()).resolves.toEqual({
        text: '',
        supported: false,
      });
      await expect(run.clipboard.write('text')).resolves.toEqual({
        supported: false,
      });
    });
  });

  describe('when the machine stops', () => {
    it('keeps viewers out and takes the console again after a start of the run itself', async () => {
      await run.screen.capture();
      const before = run.screen.identity();
      const change = run.expectEnd();
      await stopMachine();
      expect(viewersAre()).toBe('block');
      await startMachine();
      await change.over();
      expect(viewersAre()).toBe('block');

      await run.screen.capture();

      expect(run.screen.identity()).not.toBe(before);
    });

    it('expects nothing after a change that the host refused', async () => {
      await run.screen.capture();
      run.expectEnd().refused();
      await stopMachine();
      await startMachine();

      await expect(run.screen.capture()).rejects.toThrow('did not do this');
    });

    it('fails one step when somebody else did it, and goes on with the next', async () => {
      await run.screen.capture();
      await stopMachine();
      await startMachine();

      await expect(run.pointer.tap(1, 1)).rejects.toMatchObject({
        outcome: 'failed',
        message:
          'The tap failed: the virtual machine was stopped or started again. The workflow did not do this.',
      });
      expect(pointerEvents(server)).toEqual([]);
      await expect(run.screen.capture()).resolves.toBeDefined();
    });

    it('says that part of an input may have been done when it stops meanwhile, and says it once', async () => {
      world.settings.keyPacingMs = 50;
      const typing = run.text
        .type('a long line of text')
        .catch((e: unknown) => e);
      while (keyEvents(server).length === 0)
        await new Promise((resolve) => setTimeout(resolve, 5));
      await stopMachine();

      await expect(typing).resolves.toMatchObject({
        outcome: 'uncertain',
        message: expect.stringContaining('Part of it may have been done.'),
      });
      await startMachine();
      await expect(run.screen.capture()).resolves.toBeDefined();
    });
  });

  it('ends an input at once when the run is canceled, with nothing left pressed', async () => {
    const canceled = new AbortController();
    const drag = run.pointer
      .swipe(
        { x1: 0, y1: 0, x2: 500, y2: 0, durationMs: 5_000 },
        canceled.signal,
      )
      .catch((error: Error) => error.message);
    while (pointerEvents(server).length < 3)
      await new Promise((resolve) => setTimeout(resolve, 5));
    canceled.abort(new Error('canceled'));

    await expect(drag).resolves.toBe('canceled');
    await world.flush();
    expect(pointerEvents(server).at(-1)?.[2]).toBe(0);
  });
});

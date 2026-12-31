import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import { Logger } from '@nestjs/common';
import {
  namedKeyCodes,
  parseKeyCombination,
} from '@rebroid/core/automation/key-combination';
import { qemuKeycode } from '@rebroid/rfb';
import type { FakeRfbServer } from '@rebroid/rfb/testing';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import {
  consoleMachines,
  openConsoleWorld,
  type ConsoleWorld,
} from '../testing/console-world';
import { RunConsole } from './run-console';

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

  it('is taken by the first step that needs it, and kept until the run ends', async () => {
    const opens = vi.spyOn(world.consolePort, 'openVnc');
    expect(viewersAre()).toBe('allow');

    await run.screen.capture();
    await run.pointer.tap(10, 10);

    expect(opens).toHaveBeenCalledTimes(1);
    expect(viewersAre()).toBe('block');
    await run.release();
    expect(viewersAre()).toBe('allow');
  });

  it('leaves viewers alone when it cannot be opened, and says what is missing', async () => {
    world.fake.changeLiveConsole(ref.hostId, ref.uuid, { vnc: 'tcp' });

    await expect(run.screen.capture()).rejects.toMatchObject({
      outcome: 'failed',
      message: expect.stringContaining('shut down and started'),
    });
    expect(viewersAre()).toBe('allow');
  });

  it('shows the screen in one size, whatever the size of the guest is', async () => {
    const { dataUrl, mimeType } = await run.screen.capture();
    const png = Buffer.from(dataUrl.split(',')[1], 'base64');

    expect(mimeType).toBe('image/png');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 800]);
    await expect(run.pointer.size()).resolves.toEqual({
      width: 1280,
      height: 800,
    });
  });

  describe('input', () => {
    it('taps, double-clicks and scrolls with the buttons a VNC server knows', async () => {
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

    it('drags from the first point to the last with the button held', async () => {
      await run.pointer.swipe({
        x1: 0,
        y1: 100,
        x2: 1279,
        y2: 100,
        durationMs: 60,
      });
      await world.flush();

      expect(pointerEvents(server)).toEqual([
        [0, 100, 0],
        [0, 100, 1],
        [426, 100, 1],
        [853, 100, 1],
        [1279, 100, 1],
        [1279, 100, 0],
      ]);
    });

    it('holds the modifiers of a combination while the last key is pressed', async () => {
      await run.desktopInput.press(combination('Ctrl+Alt+Delete'), 1);
      await run.desktopInput.press(combination('Alt+Tab'), 2);
      await world.flush();

      expect(keyEvents(server)).toEqual(
        keys(
          '+ControlLeft +AltLeft +Delete -Delete -AltLeft -ControlLeft +AltLeft +Tab -Tab +Tab -Tab -AltLeft',
        ),
      );
    });

    it('names only keys that the console can send', () => {
      expect(
        namedKeyCodes.filter((code) => qemuKeycode(code) === undefined),
      ).toEqual([]);
    });

    it('presses the key that has the letter on the keyboard of the machine', async () => {
      await world.world.metadata.setKeyboardLayout(
        { userId: 'alice', scope: 'owner' },
        ref,
        'de',
      );
      await run.desktopInput.press(combination('Ctrl+Z'), 1);
      await run.desktopInput.press(combination('Ctrl+/'), 1);
      await world.flush();

      expect(keyEvents(server)).toEqual(
        keys(
          '+ControlLeft +KeyY -KeyY -ControlLeft +ControlLeft +ShiftLeft +Digit7 -Digit7 -ShiftLeft -ControlLeft',
        ),
      );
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

    it('sends nothing to a paused machine, which would throw it away', async () => {
      isPaused = true;
      await expect(run.pointer.tap(1, 1)).rejects.toMatchObject({
        outcome: 'failed',
        message: 'The tap failed: the virtual machine is paused.',
      });
      await expect(run.screen.capture()).resolves.toBeDefined();
      expect(pointerEvents(server)).toEqual([]);
    });

    it('says that a position means nothing without a tablet', async () => {
      world.fake.changeLiveConsole(ref.hostId, ref.uuid, { tablet: false });
      await expect(run.pointer.tap(1, 1)).rejects.toMatchObject({
        outcome: 'unsupported',
        message: expect.stringContaining('no tablet pointer'),
      });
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

    it('takes the console again without a word when the run asked for a shutdown', async () => {
      await run.screen.capture();
      run.expectEnd();
      await stopMachine();
      await startMachine();

      await expect(run.screen.capture()).resolves.toBeDefined();
    });

    it('knows a shutdown it asked for before it took the console', async () => {
      run.expectEnd();
      await run.screen.capture();
      await stopMachine();
      await startMachine();

      await expect(run.screen.capture()).resolves.toBeDefined();
    });

    it('keeps the console that a step took before the change was reported', async () => {
      await run.screen.capture();
      const change = run.expectEnd();
      await stopMachine();
      await startMachine();
      await run.screen.capture();
      const taken = run.screen.identity();

      await change.over();
      expect(run.screen.identity()).toBe(taken);
      await stopMachine();
      await expect(run.screen.capture()).rejects.toThrow('did not do this');
    });

    it.each([
      ['read', () => run.clipboard.read(), 'Reading'],
      ['write', () => run.clipboard.write('text'), 'Writing'],
    ])(
      'says once that the machine stopped during a clipboard %s',
      async (_, step, subject) => {
        await run.text.type('a');
        const failing = expect(step()).rejects.toThrow(
          `${subject} the clipboard failed: the virtual machine was stopped or started again.`,
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
        await stopMachine();
        await failing;
        await startMachine();

        await expect(run.screen.capture()).resolves.toBeDefined();
      },
    );

    it('expects nothing after a change that the host refused', async () => {
      await run.screen.capture();
      run.expectEnd().refused();
      await stopMachine();
      await startMachine();

      await expect(run.screen.capture()).rejects.toThrow('did not do this');
    });

    it('lets viewers in when the access to the machine changed, until the next step', async () => {
      await run.screen.capture();
      world.service.closeForMachine(ref, 'revoked');
      await world.flush();
      expect(viewersAre()).toBe('allow');

      await run.screen.capture();
      expect(viewersAre()).toBe('block');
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

  it('lets the next run take the console before the last one gave it back', async () => {
    await run.screen.capture();
    const next = newRun();
    await next.screen.capture();

    await run.release();

    expect(viewersAre()).toBe('block');
    await expect(next.screen.capture()).resolves.toBeDefined();
    await next.release();
    expect(viewersAre()).toBe('allow');
  });
});

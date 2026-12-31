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
  clipboardFlag,
  encoding,
  encodeKeyEvent,
  encodePointerEvent,
  encodeSetDesktopSize,
  encodeFramebufferUpdateRequest,
  qemuKeycode,
} from '@rebroid/rfb';
import type { FakeRfbServer, FakeRfbServerOptions } from '@rebroid/rfb/testing';
import { inflateSync } from 'node:zlib';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import {
  VmConsoleAutomationError,
  type VmConsoleAcquireOptions,
} from '../../contracts/vm-console-automation.port';
import {
  consoleCallers,
  consoleMachines as machines,
  openConsoleWorld,
  type ConsoleWorld,
} from '../../testing/console-world';
import { makeConsoleReady } from '../../testing/fake-rfb-consoles';

const [seedA, seedB] = seedHosts(['a', 'b']);
const ref: MachineRef = machines.web;
const logical = { width: 320, height: 200 };

/** The RGB pixels of a PNG written by `encodePng` (no filters). */
const decodeRgb = (png: Buffer) => {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const data: Buffer[] = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('latin1', offset + 4, offset + 8);
    if (type === 'IDAT')
      data.push(png.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  const lines = inflateSync(Buffer.concat(data));
  const rgb = Buffer.alloc(width * height * 3);
  for (let row = 0; row < height; row += 1) {
    lines.copy(rgb, row * width * 3, row * (width * 3 + 1) + 1);
  }
  const pixel = (x: number, y: number) => [
    ...rgb.subarray((y * width + x) * 3, (y * width + x) * 3 + 3),
  ];
  return { width, height, pixel };
};

/** A Raw rectangle of one colour (red 255, green 0, blue 0) in the server's BGRX format. */
const red = (width: number, height: number) => {
  const data = Buffer.alloc(width * height * 4);
  for (let index = 0; index < data.length; index += 4) data[index + 2] = 255;
  return data;
};

const keyTimeline = (server: FakeRfbServer) =>
  server.messages.flatMap((message) =>
    message.type === 'qemuExtendedKeyEvent'
      ? [`${message.down ? '+' : '-'}${message.keycode}`]
      : [],
  );

const pointerTimeline = (server: FakeRfbServer) =>
  server.messages.flatMap((message) =>
    message.type === 'pointerEvent'
      ? [`${message.x},${message.y},${message.buttons}`]
      : [],
  );

/** The timeline a sequence of `+Code` and `-Code` words makes. */
const keys = (words: string) =>
  words.split(' ').map((word) => {
    const keycode = qemuKeycode(word.slice(1));
    if (keycode === undefined) throw new Error(`Unknown key ${word}`);
    return `${word[0]}${keycode}`;
  });

/**
 * Plays the guest's side of the extended clipboard for a spec: answers a
 * notify with a request, answers a request with `current` (or not at all when
 * it is null, as QEMU does for an empty clipboard), and records what the
 * automation provided.
 */
const answerClipboard = (server: FakeRfbServer, current: string | null) => {
  const handled = new Set<unknown>();
  const provided: string[] = [];
  const timer = setInterval(() => {
    for (const message of server.messages) {
      if (message.type !== 'clientCutText' || !message.extended) continue;
      if (handled.has(message)) continue;
      handled.add(message);
      const flags = message.raw.readUInt32BE(8);
      if (flags & clipboardFlag.caps) continue;
      if (flags & clipboardFlag.notify) server.sendClipboardRequest();
      else if (flags & clipboardFlag.request) {
        if (current !== null) server.sendClipboardProvide(current);
      } else if (flags & clipboardFlag.provide) {
        const body = inflateSync(message.raw.subarray(12)).subarray(4);
        provided.push(
          body.toString('utf8').replace(/\0.*$/s, '').replace(/\r\n/g, '\n'),
        );
      }
    }
  }, 2);
  return { provided, stop: () => clearInterval(timer) };
};

describe('automation console (Seam 1)', () => {
  let w: ConsoleWorld;
  let stops: (() => void)[];

  /** The machine's fake RFB server, QEMU-like, made before the first connection. */
  const server = (options: FakeRfbServerOptions = {}, target = ref) =>
    w.rfb.serverOf(target, {
      qemuLike: true,
      width: 640,
      height: 480,
      ...options,
    });

  const acquire = (
    options: Partial<VmConsoleAcquireOptions> = {},
    target = ref,
  ) =>
    w.automation.acquire(target, {
      resolution: logical,
      viewerInput: 'allow',
      ...options,
    });

  const rejection = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error;
    }
    throw new Error('Expected a rejection.');
  };

  const codeOf = async (promise: Promise<unknown>) => {
    const error = await rejection(promise);
    expect(error).toBeInstanceOf(VmConsoleAutomationError);
    return (error as VmConsoleAutomationError).code;
  };

  const pump = (current: string | null) => {
    const answering = answerClipboard(server(), current);
    stops.push(answering.stop);
    return answering;
  };

  const waitFor = async (check: () => boolean, turns = 200) => {
    for (let turn = 0; turn < turns && !check(); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(check()).toBe(true);
  };

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    stops = [];
    w = await openConsoleWorld(
      new InMemoryLibvirt([
        { id: 'a', kind: 'local', seed: seedA },
        { id: 'b', kind: 'local', seed: seedB },
      ]),
    );
  });

  afterEach(async () => {
    for (const stop of stops) stop();
    await w.close();
  });

  describe('one connection per machine', () => {
    it('opens the machine once for leases that share it, and closes it with the last release', async () => {
      const opens = vi.spyOn(w.consolePort, 'openVnc');
      const fake = server();

      const first = await acquire();
      const second = await acquire({ viewerInput: 'block' });

      expect(opens).toHaveBeenCalledTimes(1);
      expect(fake.clientInits).toEqual([true]);
      await first.release();
      await first.release();
      expect(w.automationState.viewOf(ref)).toEqual({
        automation: 'active',
        viewerInput: 'block',
      });
      await expect(second.screenshot()).resolves.toMatchObject(logical);
      await expect(first.ended).resolves.toBe('released');

      await second.release();
      await expect(second.ended).resolves.toBe('released');
      expect(w.automationState.viewOf(ref).automation).toBe('idle');
      await acquire();
      expect(opens).toHaveBeenCalledTimes(2);
    });

    it('lets two acquires that arrive together share the connection', async () => {
      const opens = vi.spyOn(w.consolePort, 'openVnc');
      server();

      const [a, b] = await Promise.all([acquire(), acquire()]);

      expect(opens).toHaveBeenCalledTimes(1);
      await a.release();
      await expect(b.screenshot()).resolves.toMatchObject(logical);
    });

    it('refuses a lease on a machine that is not running or whose console is not ready', async () => {
      expect(await codeOf(acquire({}, machines.db))).toBe(
        'console_unavailable',
      );

      w.fake.configureConsole(ref.hostId, ref.uuid, { vnc: 'tcp' });
      w.fake.changeLiveConsole(ref.hostId, ref.uuid, { vnc: 'tcp' });
      expect(await codeOf(acquire())).toBe('console_unavailable');
    });

    it('refuses a bad resolution and a lease while virtual machines are off', async () => {
      server();
      expect(
        await codeOf(acquire({ resolution: { width: 0, height: 200 } })),
      ).toBe('invalid_argument');
      expect(
        await codeOf(acquire({ resolution: { width: 10.5, height: 200 } })),
      ).toBe('invalid_argument');

      w.features.turnOff();
      expect(await codeOf(acquire())).toBe('feature_disabled');
    });

    it('stops at the most automation connections, counting machines and not leases', async () => {
      w.settings.maxAutomation = 1;
      server();
      server({}, machines.ci);
      const first = await acquire();
      const second = await acquire();

      expect(await codeOf(acquire({}, machines.ci))).toBe('automation_limit');

      await first.release();
      await second.release();
      const lease = await acquire({}, machines.ci);
      expect(lease.resolution).toEqual(logical);
    });

    it('counts a machine that a run keeps while nothing is connected', async () => {
      w.settings.maxAutomation = 1;
      server();
      server({}, machines.ci);
      const letGo = w.automationState.blockForRun(ref);

      expect(await codeOf(acquire({}, machines.ci))).toBe('automation_limit');
      await expect(acquire()).resolves.toBeDefined();
      letGo();
    });

    it('puts the size back when the only acquire aborts while it is changed', async () => {
      const fake = server();
      const controller = new AbortController();
      const outcome = acquire({ signal: controller.signal });
      void fake
        .waitForMessage((message) => message.type === 'setDesktopSize')
        .then(() => controller.abort(new Error('changed my mind')));

      await expect(outcome).rejects.toThrow('changed my mind');

      await waitFor(() => w.automationState.viewOf(ref).automation === 'idle');
      expect([fake.width, fake.height]).toEqual([640, 480]);
    });

    it('gives up a connection nobody waits for when the only acquire aborts', async () => {
      const fake = server();
      const controller = new AbortController();

      const outcome = acquire({ signal: controller.signal });
      controller.abort(new Error('changed my mind'));

      await expect(outcome).rejects.toThrow('changed my mind');
      await waitFor(() => w.automationState.viewOf(ref).automation === 'idle');
      await w.flush();
      // The machine can be leased again.
      const lease = await acquire();
      expect(lease.mode).toBe('native');
      expect(fake.clientInits.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('resolution', () => {
    it('is native when the guest takes the size, and the screenshot has the logical size', async () => {
      const fake = server();

      const lease = await acquire();

      expect(lease.mode).toBe('native');
      expect(lease.resolution).toEqual(logical);
      const sizes = fake.messages.filter(
        (message) => message.type === 'setDesktopSize',
      );
      expect(sizes.map(({ width, height }) => ({ width, height }))).toEqual([
        logical,
      ]);
      const shot = await lease.screenshot();
      expect([shot.width, shot.height]).toEqual([320, 200]);
      expect(decodeRgb(shot.png)).toMatchObject({ width: 320, height: 200 });
    });

    it('is native when the guest forwards the request and then shows the size', async () => {
      server({
        resize: { kind: 'forwarded', followUp: { width: 320, height: 200 } },
      });

      const lease = await acquire();

      expect(lease.mode).toBe('native');
    });

    it('is scaled when the guest refuses, and then maps screenshots and pointer coordinates', async () => {
      const fake = server({ resize: { kind: 'reject', status: 1 } });

      const lease = await acquire();

      expect(lease.mode).toBe('scaled');
      fake.sendFramebufferUpdate([
        { x: 0, y: 0, width: 320, height: 240, data: red(320, 240) },
      ]);
      await w.flush();
      const shot = await lease.screenshot();
      expect([shot.width, shot.height]).toEqual([320, 200]);
      const picture = decodeRgb(shot.png);
      expect(picture.pixel(100, 50)).toEqual([255, 0, 0]);
      expect(picture.pixel(200, 150)).toEqual([0, 0, 0]);
      expect((await lease.screenshot()).png.equals(shot.png)).toBe(true);

      await lease.pointer([
        { x: 160, y: 100, buttons: 1 },
        { x: 160, y: 100, buttons: 0 },
      ]);
      const moved = fake.messages.filter(
        (message) => message.type === 'pointerEvent',
      );
      expect(moved).toEqual([
        expect.objectContaining({ x: 321, y: 241, buttons: 1 }),
        expect.objectContaining({ x: 321, y: 241, buttons: 0 }),
      ]);
    });

    it('is scaled when the guest forwards the request and never shows the size', async () => {
      w.settings.timings = { ...w.settings.timings, resizeMs: 60 };
      server({ resize: { kind: 'forwarded' } });

      const lease = await acquire();

      expect(lease.mode).toBe('scaled');
    });

    it('switches to scaled when the guest changes its size, keeping the coordinates steps see', async () => {
      const fake = server();
      const lease = await acquire();

      fake.sendExtendedDesktopSize({ width: 400, height: 300 });
      await w.flush();

      expect(lease.mode).toBe('scaled');
      expect(lease.resolution).toEqual(logical);
      const shot = await lease.screenshot();
      expect([shot.width, shot.height]).toEqual([320, 200]);
      await lease.pointer([{ x: 319, y: 199, buttons: 0 }]);
      expect(
        fake.messages.filter((message) => message.type === 'pointerEvent'),
      ).toEqual([expect.objectContaining({ x: 399, y: 299 })]);
    });

    it('rejects a sequence with a pointer event outside the logical screen before sending any of it', async () => {
      const fake = server();
      const lease = await acquire();
      const start = { x: 1, y: 1, buttons: 0 };

      expect(
        await codeOf(lease.pointer([start, { x: 320, y: 0, buttons: 0 }])),
      ).toBe('invalid_argument');
      expect(
        await codeOf(lease.pointer([start, { x: 1, y: -1, buttons: 0 }])),
      ).toBe('invalid_argument');
      expect(pointerTimeline(fake)).toEqual([]);
    });

    it('refuses a different resolution while a lease holds one', async () => {
      server();
      const lease = await acquire();

      expect(
        await codeOf(acquire({ resolution: { width: 640, height: 480 } })),
      ).toBe('console_resolution_conflict');
      await expect(acquire()).resolves.toBeDefined();
      await lease.release();
    });

    it('puts the previous size back with the last release', async () => {
      const fake = server();
      const first = await acquire();
      const second = await acquire();

      await first.release();
      expect(fake.height).toBe(200);
      await second.release();

      expect(
        fake.messages
          .filter((message) => message.type === 'setDesktopSize')
          .map(({ width, height }) => [width, height]),
      ).toEqual([
        [320, 200],
        [640, 480],
      ]);
      expect([fake.width, fake.height]).toEqual([640, 480]);
    });

    it('asks for no size when the screen already has it, and restores nothing', async () => {
      const fake = server({ width: 320, height: 200 });

      const lease = await acquire();
      await lease.release();

      expect(lease.mode).toBe('native');
      expect(
        fake.messages.filter((message) => message.type === 'setDesktopSize'),
      ).toEqual([]);
    });

    it('restores nothing after a refused resize', async () => {
      const fake = server({ resize: { kind: 'reject', status: 2 } });

      const lease = await acquire();
      await lease.release();

      expect(
        fake.messages.filter((message) => message.type === 'setDesktopSize'),
      ).toHaveLength(1);
    });
  });

  describe('viewers', () => {
    const viewerCaps = { control: true, clipboard: false };

    const barrier = async (
      fake: FakeRfbServer,
      viewer: { send(b: Uint8Array): void },
      x: number,
    ) => {
      viewer.send(
        encodeFramebufferUpdateRequest(true, { x, y: 0, width: 1, height: 1 }),
      );
      await fake.waitForMessage(
        (message) =>
          message.type === 'framebufferUpdateRequest' && message.x === x,
      );
    };

    it('drop a viewer’s resize while leased and let it through again after the release', async () => {
      const fake = server();
      const { viewer } = await w.openConsole(
        ref,
        consoleCallers.alice,
        viewerCaps,
      );
      const lease = await acquire();

      viewer.send(encodeSetDesktopSize(321, 123, []));
      await barrier(fake, viewer, 1);
      const during = fake.messages.filter(
        (message) => message.type === 'setDesktopSize' && message.width === 321,
      );
      await lease.release();
      viewer.send(encodeSetDesktopSize(321, 123, []));
      await barrier(fake, viewer, 2);

      expect(during).toEqual([]);
      expect(
        fake.messages.filter(
          (message) =>
            message.type === 'setDesktopSize' && message.width === 321,
        ),
      ).toHaveLength(1);
    });

    it('pass a viewer’s keys and pointer while leased with viewerInput allow', async () => {
      const fake = server();
      const { viewer } = await w.openConsole(
        ref,
        consoleCallers.alice,
        viewerCaps,
      );
      await acquire({ viewerInput: 'allow' });

      viewer.send(encodeKeyEvent(true, 0x61));
      viewer.send(encodePointerEvent(0, 5, 6));
      await barrier(fake, viewer, 3);

      expect(
        fake.messages.filter((message) => message.type === 'keyEvent'),
      ).toHaveLength(1);
      expect(
        fake.messages.filter((message) => message.type === 'pointerEvent'),
      ).toHaveLength(1);
    });

    it('drop a viewer’s keys and pointer while leased with viewerInput block, and let them through after', async () => {
      const fake = server();
      const { viewer } = await w.openConsole(ref, consoleCallers.alice, {
        control: true,
        clipboard: true,
      });
      const lease = await acquire({ viewerInput: 'block' });

      viewer.send(encodeKeyEvent(true, 0x61));
      viewer.send(encodePointerEvent(0, 5, 6));
      viewer.send(encodeSetDesktopSize(321, 123, []));
      await barrier(fake, viewer, 4);
      const blocked = fake.messages.filter(
        (message) =>
          message.type === 'keyEvent' ||
          message.type === 'pointerEvent' ||
          (message.type === 'setDesktopSize' && message.width === 321),
      );
      await lease.release();
      viewer.send(encodeKeyEvent(true, 0x61));
      viewer.send(encodePointerEvent(0, 5, 6));
      await barrier(fake, viewer, 5);

      expect(blocked).toEqual([]);
      expect(
        fake.messages.filter(
          (message) =>
            message.type === 'keyEvent' || message.type === 'pointerEvent',
        ),
      ).toHaveLength(2);
    });

    it('announce the state on the domain', async () => {
      server();
      const seen: string[] = [];
      const stop = w.automationState.subscribe((_, view) =>
        seen.push(`${view.automation}/${view.viewerInput}`),
      );
      stops.push(stop);

      const first = await acquire({ viewerInput: 'allow' });
      const second = await acquire({ viewerInput: 'block' });
      await second.release();
      await first.release();

      expect(seen).toEqual([
        'active/allow',
        'active/block',
        'active/allow',
        'idle/allow',
      ]);
    });
  });

  describe('keys', () => {
    it('sends the events in order with a pause between them', async () => {
      const fake = server();
      const lease = await acquire({ keyPacingMs: 30 });

      const started = Date.now();
      await lease.keys([
        { code: 'ControlLeft', down: true },
        { code: 'KeyA', down: true },
        { code: 'KeyA', down: false },
        { code: 'ControlLeft', down: false },
      ]);

      expect(Date.now() - started).toBeGreaterThanOrEqual(80);
      expect(keyTimeline(fake)).toEqual(
        keys('+ControlLeft +KeyA -KeyA -ControlLeft'),
      );
    });

    it('takes the pacing from the settings when the lease asks for none', async () => {
      w.settings.keyPacingMs = 25;
      server();
      const lease = await acquire();

      const started = Date.now();
      await lease.keys([
        { code: 'KeyA', down: true },
        { code: 'KeyA', down: false },
        { code: 'KeyB', down: true },
      ]);

      expect(Date.now() - started).toBeGreaterThanOrEqual(45);
    });

    it('refuses an unknown key before sending anything', async () => {
      const fake = server();
      const lease = await acquire();

      expect(
        await codeOf(
          lease.keys([
            { code: 'KeyA', down: true },
            { code: 'NoSuchKey', down: true },
          ]),
        ),
      ).toBe('unknown_key');
      expect(keyTimeline(fake)).toEqual([]);
    });

    it('releases the keys it holds when it is aborted halfway', async () => {
      const fake = server();
      const lease = await acquire({ keyPacingMs: 40 });
      const controller = new AbortController();

      const outcome = lease.keys(
        [
          { code: 'ShiftLeft', down: true },
          { code: 'KeyA', down: true },
          { code: 'KeyA', down: false },
          { code: 'ShiftLeft', down: false },
        ],
        controller.signal,
      );
      setTimeout(() => controller.abort(new Error('stop')), 55);

      await expect(outcome).rejects.toThrow('stop');
      expect(keyTimeline(fake).slice(-2)).toEqual(keys('-KeyA -ShiftLeft'));
    });

    it('runs two leases’ sequences one after the other', async () => {
      const fake = server();
      const first = await acquire({ keyPacingMs: 10 });
      const second = await acquire({ keyPacingMs: 10 });

      await Promise.all([
        first.keys([
          { code: 'KeyA', down: true },
          { code: 'KeyA', down: false },
        ]),
        second.keys([
          { code: 'KeyB', down: true },
          { code: 'KeyB', down: false },
        ]),
      ]);

      expect(keyTimeline(fake)).toEqual(keys('+KeyA -KeyA +KeyB -KeyB'));
    });
  });

  describe('pointer', () => {
    const drag = [
      { x: 10, y: 10, buttons: 1 },
      { x: 20, y: 20, buttons: 1 },
      { x: 30, y: 30, buttons: 1 },
      { x: 30, y: 30, buttons: 0 },
    ];

    it('waits until the guest uses its tablet, and refuses when it does not', async () => {
      const fake = server();
      const pointerType = (absolute: number) =>
        fake.sendFramebufferUpdate([
          {
            x: absolute,
            y: 0,
            width: 320,
            height: 200,
            encoding: encoding.qemuPointerTypeChange,
            data: Buffer.alloc(0),
          },
        ]);
      const lease = await acquire();
      const click = () => lease.pointer([{ x: 1, y: 1, buttons: 0 }]);
      pointerType(0);
      await w.flush();
      expect(await codeOf(click())).toBe('pointer_unavailable');
      expect(fake.messages.some(({ type }) => type === 'pointerEvent')).toBe(
        false,
      );

      const waiting = click();
      await w.flush();
      pointerType(1);
      await expect(waiting).resolves.toBeUndefined();
    });

    it('refuses a machine without a tablet before sending anything, and still sends keys', async () => {
      makeConsoleReady(w.fake, ref, { tablet: false });
      const fake = server();
      const lease = await acquire();

      expect(await codeOf(lease.pointer(drag))).toBe('pointer_unavailable');
      await lease.keys([{ code: 'KeyA', down: true }]);

      expect(pointerTimeline(fake)).toEqual([]);
      expect(keyTimeline(fake)).toEqual(keys('+KeyA'));
    });

    it('waits for the keys before it, and the keys after it wait for its last event', async () => {
      const fake = server();
      const first = await acquire({ keyPacingMs: 10 });
      const second = await acquire({ keyPacingMs: 10 });

      await Promise.all([
        first.keys([
          { code: 'KeyA', down: true },
          { code: 'KeyA', down: false },
        ]),
        second.pointer(drag),
        first.keys([
          { code: 'KeyB', down: true },
          { code: 'KeyB', down: false },
        ]),
      ]);

      expect(
        fake.messages.flatMap(({ type }) =>
          type === 'qemuExtendedKeyEvent' || type === 'pointerEvent'
            ? [type === 'pointerEvent' ? 'pointer' : 'key']
            : [],
        ),
      ).toEqual([
        ...['key', 'key'],
        ...['pointer', 'pointer', 'pointer', 'pointer'],
        ...['key', 'key'],
      ]);
    });

    it('releases the held button where it is when it is aborted halfway', async () => {
      const fake = server();
      const lease = await acquire();
      const controller = new AbortController();

      const outcome = lease.pointer(drag, {
        pacingMs: 40,
        signal: controller.signal,
      });
      setTimeout(() => controller.abort(new Error('stop')), 55);

      await expect(outcome).rejects.toThrow('stop');
      await waitFor(() => pointerTimeline(fake).length === 3);
      expect(pointerTimeline(fake)).toEqual(['10,10,1', '20,20,1', '20,20,0']);
    });

    it('releases held buttons and keys before the last release closes the connection', async () => {
      // Already at the size the lease asks for, so the release has no size to put back.
      const fake = server({ width: 320, height: 200 });
      const lease = await acquire({ keyPacingMs: 500 });

      const dragging = lease.pointer(drag);
      const typing = lease.keys([
        { code: 'KeyA', down: true },
        { code: 'KeyA', down: false },
      ]);
      const outcomes = Promise.all([codeOf(dragging), codeOf(typing)]);
      await waitFor(() => pointerTimeline(fake).length === 1);
      await lease.release();

      expect(await outcomes).toEqual(['lease_ended', 'lease_ended']);
      expect(pointerTimeline(fake)).toEqual(['10,10,1', '10,10,0']);
      expect(keyTimeline(fake)).toEqual([]);
    });

    it('refuses a sequence that ends with a button held, and a bad pacing', async () => {
      const fake = server();
      const lease = await acquire();

      expect(await codeOf(lease.pointer(drag.slice(0, 2)))).toBe(
        'invalid_argument',
      );
      expect(await codeOf(lease.pointer(drag, { pacingMs: 1_001 }))).toBe(
        'invalid_argument',
      );
      expect(pointerTimeline(fake)).toEqual([]);
    });
  });

  describe('a picture after an input', () => {
    const paint = (fake: FakeRfbServer) =>
      fake.sendFramebufferUpdate([
        { x: 0, y: 0, width: 1, height: 1, data: red(1, 1) },
      ]);

    it('waits for the frame the input leads to, on a screen that was quiet', async () => {
      w.settings.timings = { ...w.settings.timings, inputLandMs: 2_000 };
      const fake = server();
      const lease = await acquire();
      await lease.screenshot();

      await lease.pointer([{ x: 5, y: 5, buttons: 0 }]);
      // Later than the screen has to be quiet for a picture.
      setTimeout(() => paint(fake), 80);
      const shot = await lease.screenshot();

      expect(decodeRgb(shot.png).pixel(0, 0)).toEqual([255, 0, 0]);
    });

    it('gives up after a short time when the input changed nothing, and does not wait again', async () => {
      w.settings.timings = { ...w.settings.timings, inputLandMs: 300 };
      server();
      const lease = await acquire();
      const timed = async () => {
        const started = Date.now();
        await lease.screenshot();
        return Date.now() - started;
      };

      await lease.keys([{ code: 'KeyA', down: true }]);

      expect(await timed()).toBeGreaterThanOrEqual(290);
      expect(await timed()).toBeLessThan(200);
    });

    it('asks a busy screen for a frame only so often', async () => {
      w.settings.timings = { ...w.settings.timings, frameIntervalMs: 100 };
      const fake = server();
      await acquire();
      const requests = () =>
        fake.messages.filter(
          (message) =>
            message.type === 'framebufferUpdateRequest' && message.incremental,
        ).length;
      const before = requests();
      const timer = setInterval(() => paint(fake), 5);
      stops.push(() => clearInterval(timer));

      await new Promise((resolve) => setTimeout(resolve, 450));

      expect(requests() - before).toBeGreaterThanOrEqual(2);
      expect(requests() - before).toBeLessThanOrEqual(5);
    });
  });

  describe('typeText', () => {
    it('types what the layout has keys for, with the modifiers held', async () => {
      const fake = server();
      const lease = await acquire();

      await lease.typeText('aB@\n');

      expect(keyTimeline(fake)).toEqual(
        keys(
          [
            '+KeyA -KeyA',
            '+ShiftLeft +KeyB -KeyB -ShiftLeft',
            '+ShiftLeft +Digit2 -Digit2 -ShiftLeft',
            '+Enter -Enter',
          ].join(' '),
        ),
      );
    });

    it('uses the layout set for the machine', async () => {
      await w.world.metadata.setKeyboardLayout(
        { userId: 'admin', scope: 'all' },
        ref,
        'de',
      );
      const fake = server();
      const lease = await acquire();

      await lease.typeText('@z');

      expect(keyTimeline(fake)).toEqual(
        keys('+AltRight +KeyQ -KeyQ -AltRight +KeyY -KeyY'),
      );
    });

    it('types a dead-key character as two strokes', async () => {
      await w.world.metadata.setKeyboardLayout(
        { userId: 'admin', scope: 'all' },
        ref,
        'fr',
      );
      const fake = server();
      const lease = await acquire();

      await lease.typeText('ê');

      expect(keyTimeline(fake)).toEqual(
        keys('+BracketLeft -BracketLeft +KeyE -KeyE'),
      );
    });

    it('fails with text_untypable, naming the characters, before sending anything', async () => {
      const fake = server();
      const lease = await acquire();

      const error = await rejection(lease.typeText('ab€c€ä'));

      expect(error).toBeInstanceOf(VmConsoleAutomationError);
      expect(error).toMatchObject({
        code: 'text_untypable',
        characters: ['€', 'ä'],
      });
      expect(keyTimeline(fake)).toEqual([]);
      expect(
        fake.messages.filter(
          (message) => message.type === 'clientCutText' && !message.extended,
        ),
      ).toEqual([]);
    });
  });

  describe('clipboard', () => {
    it('is null unless the console reports a connected agent, asked at call time', async () => {
      server();
      const lease = await acquire();

      expect(await lease.clipboard()).not.toBeNull();

      w.fake.changeLiveConsole(ref.hostId, ref.uuid, {
        clipboard: 'agent-disconnected',
      });
      expect(await lease.clipboard()).toBeNull();

      w.fake.changeLiveConsole(ref.hostId, ref.uuid, {
        clipboard: 'none',
      });
      expect(await lease.clipboard()).toBeNull();

      w.fake.changeLiveConsole(ref.hostId, ref.uuid, {
        clipboard: 'agent-connected',
      });
      expect(await lease.clipboard()).not.toBeNull();
    });

    it('reads what the guest provides and writes through notify', async () => {
      server();
      const guest = pump('from the guest');
      const lease = await acquire();
      const board = await lease.clipboard();

      expect(await board?.read()).toBe('from the guest');
      await board?.write('to the guest');

      await waitFor(() => guest.provided.length === 1);
      expect(guest.provided).toEqual(['to the guest']);
    });

    it('waits for the text that a key press before it copies', async () => {
      const fake = server();
      pump('copied just now');
      const lease = await acquire();
      const board = await lease.clipboard();
      await lease.keys([
        { code: 'KeyC', down: true },
        { code: 'KeyC', down: false },
      ]);

      const read = board?.read();
      await new Promise((resolve) => setTimeout(resolve, 30));
      const requests = () =>
        fake.messages.filter(
          (message) =>
            message.type === 'clientCutText' &&
            message.extended &&
            (message.raw.readUInt32BE(8) &
              (clipboardFlag.caps | clipboardFlag.request)) ===
              clipboardFlag.request,
        ).length;
      expect(requests()).toBe(0);
      fake.sendClipboardNotify();

      expect(await read).toBe('copied just now');
      expect(requests()).toBe(1);
    });

    it('gives the text to a guest that asks for it only at the paste', async () => {
      const fake = server();
      const lease = await acquire();
      await (await lease.clipboard())?.write('for later');

      const guest = pump(null);
      fake.sendClipboardRequest();
      await waitFor(() => guest.provided.includes('for later'));
    });

    it('reads back what it wrote until the guest copies something', async () => {
      const fake = server();
      pump('from the guest');
      const lease = await acquire();
      const board = await lease.clipboard();
      await board?.write('own text');
      expect(await board?.read()).toBe('own text');

      fake.sendClipboardNotify();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(await board?.read()).toBe('from the guest');
    });

    it('reads an empty string when the guest never answers', async () => {
      server();
      pump(null);
      const lease = await acquire();
      const board = await lease.clipboard();

      expect(await board?.read()).toBe('');
    });
  });

  describe('ending', () => {
    it('settles every lease’s ended when the machine stops', async () => {
      server();
      const first = await acquire();
      const second = await acquire();

      w.fake.forceOffMachine(ref.hostId, ref.uuid);
      await w.flush();

      await expect(first.ended).resolves.toBe('machine_stopped');
      await expect(second.ended).resolves.toBe('machine_stopped');
      expect(w.automationState.viewOf(ref).automation).toBe('idle');
      expect(await codeOf(first.screenshot())).toBe('lease_ended');
      expect(await codeOf(first.keys([]))).toBe('lease_ended');
      await first.release();
    });

    it('settles when the machine is undefined', async () => {
      server();
      const lease = await acquire();

      w.fake.undefineMachine(ref.hostId, ref.uuid);
      await w.flush();

      await expect(lease.ended).resolves.toBe('machine_stopped');
    });

    it('settles with revoked when virtual machines are turned off', async () => {
      server();
      const lease = await acquire();

      w.features.turnOff();
      await w.flush();

      await expect(lease.ended).resolves.toBe('revoked');
      expect(w.automationState.viewOf(ref).automation).toBe('idle');
    });

    it('settles when the machine turns out to be in another run after the host resynced', async () => {
      server();
      const lease = await acquire();

      w.fake.drop('a');
      w.fake.loadSeed(seedA);
      makeConsoleReady(w.fake, ref);
      w.fake.restore('a');
      await w.flush();

      await expect(lease.ended).resolves.toBe('machine_stopped');
    });

    it('settles on a host or machine close request, and not for other machines', async () => {
      server();
      server({}, machines.ci);
      const web = await acquire();
      const ci = await acquire({}, machines.ci);

      w.service.closeForHost('a', 'upstream_failed');
      await w.flush();

      await expect(web.ended).resolves.toBe('upstream_failed');
      expect(w.automationState.viewOf(machines.ci).automation).toBe('active');
      w.service.closeForMachine(machines.ci, 'machine_stopped');
      await expect(ci.ended).resolves.toBe('machine_stopped');
    });

    it('settles with upstream_failed when the machine drops the connection and no event follows', async () => {
      const fake = server();
      const lease = await acquire();

      fake.close();

      await expect(lease.ended).resolves.toBe('upstream_failed');
    });

    it.each([
      ['its owner loses access', () => w.service.revokeForUsers(['alice'])],
      [
        'the machine gets another owner',
        async () => {
          await w.world.own(ref, 'carol');
          w.world.model.refreshMachineView(ref);
        },
      ],
    ])('settles with revoked when %s, and types no further', async (_, end) => {
      const fake = server();
      const lease = await acquire({ keyPacingMs: 10 });
      const typing = codeOf(lease.typeText('a'.repeat(1_000)));
      await waitFor(() => keyTimeline(fake).length > 0);

      await end();

      await expect(lease.ended).resolves.toBe('revoked');
      await expect(typing).resolves.toBe('lease_ended');
      const sent = keyTimeline(fake).length;
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(keyTimeline(fake)).toHaveLength(sent);
    });

    it('goes on when only the owner of another machine loses access', async () => {
      server();
      const lease = await acquire();
      w.service.revokeForUsers(['nobody']);
      await w.flush();
      await expect(lease.screenshot()).resolves.toBeDefined();
    });

    it('goes on when the end of the run before is told late', async () => {
      server();
      const lease = await acquire();

      w.fake.emit({ kind: 'machine', change: 'stopped', ...ref });
      await w.flush();

      await expect(lease.screenshot()).resolves.toBeDefined();
    });

    it('lets go of a held button and puts the size back when Rebroid shuts down, and opens nothing after', async () => {
      const fake = server();
      const lease = await acquire();
      const drag = codeOf(
        lease.pointer(
          [
            { x: 1, y: 1, buttons: 1 },
            { x: 9, y: 9, buttons: 0 },
          ],
          { pacingMs: 1_000 },
        ),
      );
      const buttons = () =>
        fake.messages.flatMap((message) =>
          message.type === 'pointerEvent' ? [message.buttons] : [],
        );
      await waitFor(() => buttons().length === 1);

      await w.service.beforeApplicationShutdown();

      await expect(lease.ended).resolves.toBe('closed');
      await expect(drag).resolves.toBe('lease_ended');
      expect(buttons()).toEqual([1, 0]);
      expect([fake.width, fake.height]).toEqual([640, 480]);
      expect(await codeOf(acquire())).toBe('console_unavailable');
    });

    it('settles with closed when Rebroid shuts down', async () => {
      server();
      const lease = await acquire();

      w.service.closeAll('closed');

      await expect(lease.ended).resolves.toBe('closed');
    });

    it('lets the machine be leased again after the run ended', async () => {
      server();
      const lease = await acquire();
      w.fake.forceOffMachine(ref.hostId, ref.uuid);
      await w.flush();
      await lease.ended;

      w.fake.startMachine(ref.hostId, ref.uuid);
      await w.flush();
      makeConsoleReady(w.fake, ref);

      const next = await acquire();
      expect(next.mode).toBe('native');
    });
  });

  describe('the review fixes', () => {
    it('treats an upper-case UUID as the machine: one connection, the lock, and the end events', async () => {
      const opens = vi.spyOn(w.consolePort, 'openVnc');
      server();
      const upper = { ...ref, uuid: ref.uuid.toUpperCase() };

      const first = await acquire({ viewerInput: 'block' }, upper);
      const second = await acquire({}, ref);

      expect(opens).toHaveBeenCalledTimes(1);
      expect(w.automationState.holdOf(ref)).toEqual({
        resizeLocked: true,
        blockInput: true,
      });
      w.fake.forceOffMachine(ref.hostId, ref.uuid);
      await w.flush();
      await expect(first.ended).resolves.toBe('machine_stopped');
      await expect(second.ended).resolves.toBe('machine_stopped');
    });

    it('refuses a reference that is not a machine', async () => {
      expect(await codeOf(acquire({}, { ...ref, uuid: 'not-a-uuid' }))).toBe(
        'invalid_argument',
      );
      expect(await codeOf(acquire({}, { hostId: 'a/b', uuid: ref.uuid }))).toBe(
        'invalid_argument',
      );
    });

    it('refuses bad options before it opens the console', async () => {
      const opens = vi.spyOn(w.consolePort, 'openVnc');
      server();

      for (const keyPacingMs of [-1, 1_001, Number.NaN]) {
        expect(await codeOf(acquire({ keyPacingMs }))).toBe('invalid_argument');
      }
      expect(
        await codeOf(acquire({ viewerInput: 'maybe' as unknown as 'allow' })),
      ).toBe('invalid_argument');

      expect(opens).not.toHaveBeenCalled();
      expect(w.automationState.viewOf(ref).automation).toBe('idle');
    });

    it('does not open the console when virtual machines were turned off while it read the console info', async () => {
      const opens = vi.spyOn(w.consolePort, 'openVnc');
      server();
      const read = w.consolePort.getConsoleInfo.bind(w.consolePort);
      vi.spyOn(w.consolePort, 'getConsoleInfo').mockImplementationOnce(
        async (target, signal) => {
          const info = await read(target, signal);
          // The flag changes without the feature's own notification having been seen yet.
          w.features.enabled = false;
          return info;
        },
      );

      expect(await codeOf(acquire())).toBe('feature_disabled');

      expect(opens).not.toHaveBeenCalled();
      expect(w.automationState.viewOf(ref).automation).toBe('idle');
    });

    it('ends an open that a stop event interrupts before the run is known', async () => {
      const opens = vi.spyOn(w.consolePort, 'openVnc');
      server();
      const read = w.consolePort.getConsoleInfo.bind(w.consolePort);
      vi.spyOn(w.consolePort, 'getConsoleInfo').mockImplementationOnce(
        async (target, signal) => {
          const info = await read(target, signal);
          w.service.closeForMachine(ref, 'machine_stopped');
          return info;
        },
      );

      expect(await codeOf(acquire())).toBe('console_unavailable');

      expect(opens).not.toHaveBeenCalled();
    });

    it('offers Raw first to a local machine and ZRLE first through an agent', async () => {
      const fake = server();
      const lease = await acquire();
      const offered = fake.messages.flatMap((message) =>
        message.type === 'setEncodings' ? [message.encodings] : [],
      );
      expect(offered[0]?.slice(0, 2)).toEqual([
        encoding.raw,
        encoding.copyRect,
      ]);
      await lease.release();

      const open = vi.spyOn(w.consolePort, 'openVnc');
      const remote = server({}, machines.ci);
      open.mockImplementationOnce(async (...args) => ({
        ...(await w.consolePort.openVnc(...args)),
        transport: 'agent',
      }));
      await acquire({}, machines.ci);
      const agentOffered = remote.messages.flatMap((message) =>
        message.type === 'setEncodings' ? [message.encodings] : [],
      );
      expect(agentOffered[0]?.[0]).toBe(encoding.zrle);
    });

    it('stops a screenshot that waits when its signal aborts', async () => {
      const fake = server();
      const lease = await acquire();
      // The guest never goes quiet, so the screenshot would wait for its timeout.
      const timer = setInterval(
        () =>
          fake.sendFramebufferUpdate([
            { x: 0, y: 0, width: 1, height: 1, data: red(1, 1) },
          ]),
        2,
      );
      stops.push(() => clearInterval(timer));
      const controller = new AbortController();

      const shot = lease.screenshot(controller.signal);
      controller.abort(new Error('enough'));

      await expect(shot).rejects.toThrow('enough');
    });

    it('stops a clipboard call that waits its turn when its signal aborts, and sends nothing for it', async () => {
      const fake = server();
      pump('guest text');
      const lease = await acquire();
      const board = await lease.clipboard();
      const controller = new AbortController();
      // Occupies the input queue while the clipboard calls wait.
      const holding = lease.keys([{ code: 'KeyA', down: true }]);

      const read = board?.read(controller.signal);
      const write = board?.write('never sent', controller.signal);
      controller.abort(new Error('enough'));

      await expect(read).rejects.toThrow('enough');
      await expect(write).rejects.toThrow('enough');
      await holding;
      await w.flush();
      expect(
        fake.messages.some(
          (message) =>
            message.type === 'clientCutText' &&
            message.raw.includes(Buffer.from('never sent')),
        ),
      ).toBe(false);
    });
  });
});

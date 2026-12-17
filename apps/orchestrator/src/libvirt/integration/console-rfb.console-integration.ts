// A real RFB handshake, VNC authentication, SetDesktopSize and the clipboard
// against QEMU's VNC server through the console port, plus the recorded
// framebuffer fixtures for the automation client. Run with
// `pnpm test:console-integration`; with `--capture-fixtures` the script also
// writes the fixtures to `packages/rfb/fixtures/qemu`.
import { Logger } from '@nestjs/common';
import {
  RfbAuthenticationError,
  RfbClient,
  clipboardFlag,
  desktopSizeStatus,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodeSetDesktopSize,
  encodeSetEncodings,
  encodeSetPixelFormat,
  encoding,
  upstreamInitHandshake,
  upstreamSecurityHandshake,
  type ServerInitResult,
} from '@rebroid/rfb';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { connectUnixSocket } from '../console/connect-unix-socket';
import type { MachineRef } from '../contracts/libvirt-host';
import {
  startConsoleHarness,
  type ConsoleHarness,
} from '../testing/console-harness';
import { RfbProbe, type ProbeMessage, type ProbeRect } from './rfb-probe';

const PASSWORD = 'secret12';

/** What this QEMU was seen to do, for the notes and for ticket 10's fake (`facts.json` in the capture directory). */
const facts: Record<string, unknown> = {};

/** The 32-bit little-endian format `RfbClient` asks for, so the fixtures decode like its own frames. */
const CLIENT_FORMAT = {
  bitsPerPixel: 32,
  depth: 24,
  bigEndian: false,
  trueColour: true,
  redMax: 255,
  greenMax: 255,
  blueMax: 255,
  redShift: 16,
  greenShift: 8,
  blueShift: 0,
};
const ENCODING_ZLIB = 6;
const ENCODING_ZRLE = 16;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const outcomeOf = (promise: Promise<unknown>): Promise<string> =>
  promise.then(
    (value) => `resolved: ${JSON.stringify(value)}`,
    (error: unknown) =>
      `rejected: ${error instanceof Error ? error.name : String(error)}`,
  );

describe('RFB against QEMU through the console port', () => {
  let harness: ConsoleHarness;

  beforeAll(async () => {
    Logger.overrideLogger(false);
    harness = await startConsoleHarness();
  }, 180_000);

  afterAll(async () => {
    console.info(`QEMU facts: ${JSON.stringify(facts)}`);
    const dir = process.env.CONSOLE_CAPTURE_DIR;
    if (dir) {
      await mkdir(dir, { recursive: true });
      await writeFile(
        join(dir, 'qemu-facts.json'),
        `${JSON.stringify(facts, null, 2)}\n`,
      );
    }
    await harness?.dispose();
  }, 120_000);

  const runOf = async (ref: MachineRef): Promise<number> => {
    const { runId } = await harness.console.getConsoleInfo(ref);
    if (runId === null) throw new Error('The machine is not running.');
    return runId;
  };

  /** `openVnc` did the security phase (the machine's password included); this is ClientInit and ServerInit. */
  const connect = async (ref: MachineRef) => {
    const { stream } = await harness.console.openVnc(ref, await runOf(ref));
    const handshake = await upstreamInitHandshake(stream, { shared: true });
    const probe = new RfbProbe(
      stream,
      handshake.serverInit.pixelFormat.bitsPerPixel / 8,
    );
    return { stream, handshake, probe };
  };

  /** Starts a machine and waits until its guest has opened the clipboard channel. */
  const bootWithAgent = async (name: string): Promise<MachineRef> => {
    const ref = {
      hostId: harness.hostId,
      uuid: await harness.define(name, {
        vnc: 'socket',
        tablet: true,
        clipboard: 'agent-disconnected',
      }),
    };
    await harness.lifecycle.start(ref);
    const deadline = Date.now() + 120_000;
    for (;;) {
      const { clipboard } = await harness.console.getConsoleInfo(ref);
      if (clipboard.state === 'agent-connected') return ref;
      if (Date.now() > deadline) {
        throw new Error(
          `The guest never opened the agent port: ${clipboard.state}`,
        );
      }
      await sleep(1_000);
    }
  };

  describe('with a password on the domain', () => {
    let ref: MachineRef;

    beforeAll(async () => {
      ref = {
        hostId: harness.hostId,
        uuid: await harness.define('console-rfb-auth', {
          vnc: 'socket',
          password: PASSWORD,
        }),
      };
      await harness.lifecycle.start(ref);
    }, 120_000);

    it('authenticates inside openVnc and returns a stream past security', async () => {
      const { stream, handshake } = await connect(ref);
      expect(handshake.serverInit.width).toBeGreaterThan(0);
      stream.destroy();
    });

    it('answers RfbClient clipboard calls on a machine without a clipboard channel', async () => {
      const { stream } = await harness.console.openVnc(ref, await runOf(ref));
      const client = await RfbClient.connect(stream, { securityDone: true });
      facts.readTextWithoutGuest = await outcomeOf(
        client.readText({ timeoutMs: 3_000 }),
      );
      facts.writeTextWithoutGuest = await outcomeOf(
        client.writeText('hello', { timeoutMs: 3_000 }),
      );
      await client.close();
    }, 60_000);

    it('rejects a wrong password', async () => {
      // The adapter does not hand its password out: go to the socket directly.
      const { vnc } = await harness.console.getConsoleInfo(ref);
      if (vnc.state !== 'ready' || vnc.socket.path === null) {
        throw new Error('The console is not ready.');
      }
      const stream = await connectUnixSocket(vnc.socket.path, 5_000);
      await expect(
        upstreamSecurityHandshake(stream, { password: 'wrong' }),
      ).rejects.toBeInstanceOf(RfbAuthenticationError);
      stream.destroy();
    });
  });

  describe('with a booted guest', () => {
    let ref: MachineRef;

    beforeAll(async () => {
      ref = await bootWithAgent('console-rfb-guest');
    }, 180_000);

    it('answers SetDesktopSize with status 4, then the new size', async () => {
      const { stream, handshake, probe } = await connect(ref);
      const { width, height } = handshake.serverInit;
      probe.write(
        encodeSetEncodings([
          encoding.raw,
          encoding.extendedDesktopSize,
          encoding.desktopSize,
        ]),
      );
      const request = (incremental: boolean) =>
        encodeFramebufferUpdateRequest(incremental, {
          x: 0,
          y: 0,
          width: 1,
          height: 1,
        });
      probe.write(request(false));
      // The answer to the first request, with no incremental request before it.
      const first = await probe.until((message) =>
        message.type === 'update' ? message : undefined,
      );
      const rects = first.type === 'update' ? first.rects : [];
      facts.firstUpdateEncodings = rects.map((rect) => rect.encoding);
      const announced = rects.find(
        (rect) => rect.encoding === encoding.extendedDesktopSize,
      );
      facts.firstUpdateExtendedDesktopSize = announced
        ? { reason: announced.x, status: announced.y }
        : null;
      expect(announced).toBeDefined();

      probe.write(
        encodeSetDesktopSize(1024, 768, [
          { id: 0, x: 0, y: 0, width: 1024, height: 768, flags: 0 },
        ]),
      );
      const sizeRects: ProbeRect[] = [];
      const deadline = Date.now() + 60_000;
      let resized = false;
      while (!resized && Date.now() < deadline) {
        probe.write(request(true));
        let message: ProbeMessage;
        try {
          message = await probe.next(2_000);
        } catch {
          continue;
        }
        if (message.type !== 'update') continue;
        for (const rect of message.rects) {
          if (
            rect.encoding === encoding.extendedDesktopSize ||
            rect.encoding === encoding.desktopSize
          ) {
            sizeRects.push(rect);
          }
        }
        resized = sizeRects.some(
          (rect) => rect.width === 1024 && rect.height === 768,
        );
      }
      stream.destroy();

      const reply = sizeRects.find(
        (rect) =>
          rect.encoding === encoding.extendedDesktopSize &&
          rect.y === desktopSizeStatus.forwarded,
      );
      expect(reply).toBeDefined();
      expect(reply).toMatchObject({ x: 1, width, height });
      expect(resized).toBe(true);
    }, 120_000);

    it('sends no ServerCutText to a client without the extended clipboard encoding', async () => {
      const { stream, probe } = await connect(ref);
      probe.write(encodeSetEncodings([encoding.raw]));
      const request = encodeFramebufferUpdateRequest(true, {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
      });
      const cutTexts: ProbeMessage[] = [];
      // The guest grabs the clipboard once a second.
      const end = Date.now() + 5_000;
      while (Date.now() < end) {
        probe.write(request);
        try {
          const message = await probe.next(500);
          if (message.type === 'cutText') cutTexts.push(message);
        } catch {
          // Nothing to read: the screen did not change.
        }
      }
      stream.destroy();
      expect(cutTexts).toEqual([]);
    }, 60_000);

    it('tells a client with the extended clipboard encoding that the guest took the clipboard', async () => {
      const { stream, probe } = await connect(ref);
      probe.write(
        encodeSetEncodings([encoding.raw, encoding.extendedClipboard]),
      );
      const caps = await probe.until((message) =>
        message.type === 'cutText' && message.extendedFlags !== null
          ? message
          : undefined,
      );
      const flags = caps.type === 'cutText' ? (caps.extendedFlags ?? 0) : 0;
      expect(flags & clipboardFlag.caps).not.toBe(0);
      // After the flags: one maximum size per format the server supports, lowest bit first.
      const sizes: number[] = [];
      for (let offset = 12; offset + 4 <= caps.raw.length; offset += 4) {
        sizes.push(caps.raw.readUInt32BE(offset));
      }
      facts.clipboardCapsFlags = flags;
      facts.clipboardCapsSizes = sizes;
      const notified = await probe.until((message) =>
        message.type === 'cutText' &&
        message.extendedFlags !== null &&
        (message.extendedFlags & clipboardFlag.notify) !== 0
          ? message.extendedFlags
          : undefined,
      );
      expect(notified & clipboardFlag.text).not.toBe(0);
      stream.destroy();
    }, 60_000);

    it('drives QEMU with RfbClient: screenshot, key, resize and clipboard', async () => {
      const { stream } = await harness.console.openVnc(ref, await runOf(ref));
      const client = await RfbClient.connect(stream, { securityDone: true });
      expect(client.width).toBeGreaterThan(0);
      expect(await client.settled({ quietMs: 1_000, timeoutMs: 20_000 })).toBe(
        true,
      );
      expect((await client.screenshot()).subarray(1, 4).toString()).toBe('PNG');
      facts.rfbClientQemuKeyEvents = client.qemuKeyEvents;
      client.keyEvent('KeyA', true);
      client.keyEvent('KeyA', false);
      const resized = await client.setDesktopSize(1024, 768, {
        timeoutMs: 30_000,
      });
      facts.rfbClientSetDesktopSize = resized;
      expect(resized).toMatchObject({ width: 1024, height: 768 });
      // The guest owns the clipboard (it grabs it every second) but never provides data.
      facts.readTextWhileGuestOwnsClipboard = await outcomeOf(
        client.readText({ timeoutMs: 4_000 }),
      );
      await client.close();
    }, 120_000);

    const captureDir = process.env.CONSOLE_CAPTURE_DIR;
    (captureDir ? it : it.skip)(
      'records Raw, Zlib and ZRLE framebuffer updates for the automation client',
      async () => {
        const recorded = [];
        for (const [name, code] of [
          ['raw', encoding.raw],
          ['zlib', ENCODING_ZLIB],
          ['zrle', ENCODING_ZRLE],
        ] as const) {
          recorded.push(await recordEncoding(name, code));
        }
        await writeCaptures(captureDir as string, recorded);
      },
      240_000,
    );

    const REGION = { x: 0, y: 0, width: 256, height: 80 };

    interface Recorded {
      name: string;
      code: number;
      handshake: ServerInitResult;
      messages: {
        raw: Buffer;
        checkpoint: string | null;
        rects: ProbeRect[];
      }[];
    }

    const recordEncoding = async (
      name: string,
      code: number,
    ): Promise<Recorded> => {
      const { stream, handshake, probe } = await connect(ref);
      const messages: Recorded['messages'] = [];
      const read = async (timeoutMs: number): Promise<ProbeMessage> => {
        const message = await probe.next(timeoutMs);
        messages.push({
          raw: message.raw,
          checkpoint: null,
          rects: message.type === 'update' ? message.rects : [],
        });
        return message;
      };
      const isRegion = (message: ProbeMessage) =>
        message.type === 'update' &&
        message.rects.some(
          (rect) =>
            rect.encoding === code &&
            rect.width === REGION.width &&
            rect.height === REGION.height,
        );
      // The whole region, non-incremental, until the answer that covers it.
      const checkpoint = async (label: string) => {
        probe.write(encodeFramebufferUpdateRequest(false, REGION));
        for (;;) {
          const message = await read(30_000);
          if (isRegion(message)) {
            messages[messages.length - 1].checkpoint = label;
            return;
          }
        }
      };
      const type = async (keysyms: number[]) => {
        for (const keysym of keysyms) {
          probe.write(encodeKeyEvent(true, keysym));
          probe.write(encodeKeyEvent(false, keysym));
          await sleep(300);
        }
      };

      probe.write(encodeSetPixelFormat(CLIENT_FORMAT));
      probe.write(encodeSetEncodings([code]));
      await checkpoint('prompt');
      await type([0x61, 0x62, 0x63]);
      await sleep(3_000);
      await checkpoint('typed');
      await type([0xff08, 0xff08, 0xff08]);
      await sleep(2_000);
      stream.destroy();
      return { name, code, handshake, messages };
    };

    /** The region the Raw capture ends with, as RGB: every Raw rectangle applied in order. */
    const rawRegion = (recorded: Recorded): Buffer => {
      const bgrx = Buffer.alloc(REGION.width * REGION.height * 4);
      for (const { rects } of recorded.messages) {
        for (const rect of rects) {
          for (let row = 0; row < rect.height; row += 1) {
            const target = ((rect.y + row) * REGION.width + rect.x) * 4;
            rect.payload.copy(
              bgrx,
              target,
              row * rect.width * 4,
              (row + 1) * rect.width * 4,
            );
          }
        }
      }
      const rgb = Buffer.alloc(REGION.width * REGION.height * 3);
      for (let pixel = 0; pixel < REGION.width * REGION.height; pixel += 1) {
        rgb[pixel * 3] = bgrx[pixel * 4 + 2];
        rgb[pixel * 3 + 1] = bgrx[pixel * 4 + 1];
        rgb[pixel * 3 + 2] = bgrx[pixel * 4];
      }
      return rgb;
    };

    const writeCaptures = async (dir: string, recorded: Recorded[]) => {
      await mkdir(dir, { recursive: true });
      const versions = (await harness.virsh(['version']))
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => /library|hypervisor/i.test(line));
      const [raw] = recorded;
      const description = {
        desktop: {
          width: raw.handshake.serverInit.width,
          height: raw.handshake.serverInit.height,
          name: raw.handshake.serverInit.name,
        },
        region: REGION,
        pixelFormat: CLIENT_FORMAT,
        keysTyped: 'abc',
        versions,
        captures: {} as Record<string, unknown>,
      };
      await writeFile(join(dir, 'qemu-region.rgb'), rawRegion(raw));
      for (const entry of recorded) {
        await writeFile(
          join(dir, `qemu-${entry.name}.rfb`),
          Buffer.concat(entry.messages.map((message) => message.raw)),
        );
        let offset = 0;
        description.captures[entry.name] = {
          encoding: entry.code,
          messages: entry.messages.map((message) => {
            const described = {
              offset,
              length: message.raw.length,
              checkpoint: message.checkpoint,
            };
            offset += message.raw.length;
            return described;
          }),
        };
      }
      await writeFile(
        join(dir, 'qemu.json'),
        `${JSON.stringify(description, null, 2)}\n`,
      );
    };
  });
});

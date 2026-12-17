// A real RFB handshake, VNC authentication, SetDesktopSize and the clipboard
// against QEMU's VNC server through the console port, plus the recorded
// framebuffer fixtures for the automation client. Run with
// `pnpm test:console-integration`; with `--capture-fixtures` the script also
// writes the fixtures to `packages/rfb/fixtures/qemu`.
import { Logger } from '@nestjs/common';
import {
  RfbAuthenticationError,
  clipboardFlag,
  desktopSizeStatus,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodeSetDesktopSize,
  encodeSetEncodings,
  encoding,
  upstreamHandshake,
  type UpstreamHandshakeResult,
} from '@rebroid/rfb';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MachineRef } from '../contracts/libvirt-host';
import {
  startConsoleHarness,
  type ConsoleHarness,
} from '../testing/console-harness';
import {
  RfbProbe,
  type ProbeMessage,
  type ProbeRect,
} from '../testing/rfb-probe';

const PASSWORD = 'secret12';
const ENCODING_ZLIB = 6;
const ENCODING_ZRLE = 16;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('RFB against QEMU through the console port', () => {
  let harness: ConsoleHarness;

  beforeAll(async () => {
    Logger.overrideLogger(false);
    harness = await startConsoleHarness();
  }, 180_000);

  afterAll(async () => {
    await harness?.dispose();
  }, 120_000);

  const runOf = async (ref: MachineRef): Promise<number> => {
    const { domainId } = await harness.console.getConsoleInfo(ref);
    if (domainId === null) throw new Error('The machine is not running.');
    return domainId;
  };

  const connect = async (ref: MachineRef, password?: string) => {
    const { stream, password: stored } = await harness.console.openVnc(
      ref,
      await runOf(ref),
    );
    const handshake = await upstreamHandshake(stream, {
      shared: true,
      password: password ?? stored ?? undefined,
    });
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

    it('authenticates with the password the port returns', async () => {
      const { stream, handshake } = await connect(ref);
      expect(handshake.security).toBe('vnc');
      expect(handshake.serverInit.width).toBeGreaterThan(0);
      stream.destroy();
    });

    it('rejects a wrong password', async () => {
      const { stream } = await harness.console.openVnc(ref, await runOf(ref));
      await expect(
        upstreamHandshake(stream, { shared: true, password: 'wrong' }),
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
      await probe.until((message) =>
        message.type === 'update' &&
        message.rects.some(
          (rect) => rect.encoding === encoding.extendedDesktopSize,
        )
          ? true
          : undefined,
      );

      probe.write(
        encodeSetDesktopSize(1024, 768, [
          { id: 0, x: 0, y: 0, width: 1024, height: 768, flags: 0 },
        ]),
      );
      const rects: ProbeRect[] = [];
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
            rects.push(rect);
          }
        }
        resized = rects.some(
          (rect) => rect.width === 1024 && rect.height === 768,
        );
      }
      stream.destroy();

      const reply = rects.find(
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
      const flags = await probe.until((message) =>
        message.type === 'cutText' && message.extendedFlags !== null
          ? message.extendedFlags
          : undefined,
      );
      expect(flags & clipboardFlag.caps).not.toBe(0);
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

    const captureDir = process.env.CONSOLE_CAPTURE_DIR;
    (captureDir ? it : it.skip)(
      'records Raw, Zlib and ZRLE framebuffer updates for the automation client',
      async () => {
        const version = await harness.virsh(['version']);
        for (const [name, code] of [
          ['raw', encoding.raw],
          ['zlib', ENCODING_ZLIB],
          ['zrle', ENCODING_ZRLE],
        ] as const) {
          await recordEncoding(captureDir as string, name, code, version);
        }
      },
      240_000,
    );

    const REGION = { x: 0, y: 0, width: 256, height: 80 };

    const recordEncoding = async (
      dir: string,
      name: string,
      code: number,
      version: string,
    ) => {
      const { stream, handshake, probe } = await connect(ref);
      const received: { raw: Buffer; checkpoint: string | null }[] = [];
      const read = async (timeoutMs: number): Promise<ProbeMessage> => {
        const message = await probe.next(timeoutMs);
        received.push({ raw: message.raw, checkpoint: null });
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
            received[received.length - 1].checkpoint = label;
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

      probe.write(encodeSetEncodings([code]));
      await checkpoint('prompt');
      await type([0x61, 0x62, 0x63]);
      await sleep(3_000);
      await checkpoint('typed');
      await type([0xff08, 0xff08, 0xff08]);
      await sleep(2_000);
      stream.destroy();

      await mkdir(dir, { recursive: true });
      await writeFile(
        join(dir, `${name}.bin`),
        Buffer.concat(received.map((entry) => entry.raw)),
      );
      let offset = 0;
      const messages = received.map((entry) => {
        const described = {
          offset,
          length: entry.raw.length,
          checkpoint: entry.checkpoint,
        };
        offset += entry.raw.length;
        return described;
      });
      await writeFile(
        join(dir, `${name}.json`),
        `${JSON.stringify(describeCapture(name, code, handshake, version, messages), null, 2)}\n`,
      );
    };

    const describeCapture = (
      name: string,
      code: number,
      handshake: UpstreamHandshakeResult,
      version: string,
      messages: { offset: number; length: number; checkpoint: string | null }[],
    ) => ({
      file: `${name}.bin`,
      encoding: code,
      region: REGION,
      serverInit: handshake.serverInit,
      setEncodings: [code],
      keysTyped: 'abc',
      versions: version
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => /libvirt|QEMU|hypervisor/i.test(line)),
      messages,
    });
  });
});

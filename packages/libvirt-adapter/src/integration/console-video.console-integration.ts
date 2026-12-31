// The screen encoder of the images against QEMU's VNC server: video for a viewer
// that takes it, exact pixels once the screen rests, and the whole screen again
// when the viewer asks. Run with `pnpm test:console-integration`.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  ServerMessageParser,
  clientPixelFormat,
  encodeClientFence,
  encodeEnableContinuousUpdates,
  encodeSetEncodings,
  encodeSetPixelFormat,
  encoding,
} from '@rebroid/rfb';
import {
  startConsoleHarness,
  type ConsoleHarness,
} from '../testing/console-harness';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (what: string, condition: () => boolean) => {
  for (const deadline = Date.now() + 15_000; !condition(); await sleep(20))
    if (Date.now() > deadline) throw new Error(`Waited too long for ${what}`);
};
const SPS = 7;

interface Rect {
  width: number;
  height: number;
  encoding: number;
  /** The encoder's flags and stream, for video. */
  flags: number;
  data: Buffer;
}

describe('the screen encoder against QEMU', () => {
  let harness: ConsoleHarness;

  beforeAll(async () => {
    harness = await startConsoleHarness();
  }, 180_000);
  afterAll(() => harness?.dispose(), 120_000);

  /** Answers as noVNC does, and keeps the rectangles that come whole in one update. */
  const watch = async (encodings: readonly number[]) => {
    const ref = {
      hostId: harness.hostId,
      uuid: await harness.define(`video-${encodings.length}`, {
        vnc: 'socket',
        tablet: true,
        clipboard: 'none',
      }),
    };
    await harness.lifecycle.start(ref);
    await sleep(3_000);
    const { runId } = await harness.console.getConsoleInfo(ref);
    const { stream } = await harness.console.openVnc(ref, runId as number);
    const area = { x: 0, y: 0, width: 0, height: 0 };
    const rects: Rect[] = [];
    const parser = new ServerMessageParser();
    const format = { ...clientPixelFormat, redShift: 0, blueShift: 16 };
    let held = Buffer.alloc(0);
    const take = (type: string, message: Buffer) => {
      if (type === 'serverInit') {
        area.width = message.readUInt16BE(0);
        area.height = message.readUInt16BE(2);
      }
      if (type === 'endOfContinuousUpdates')
        stream.write(encodeEnableContinuousUpdates(true, area));
      if (type === 'serverFence')
        stream.write(encodeClientFence(1, message.subarray(9)));
      if (type !== 'framebufferUpdate') return;
      const kind = message.readInt32BE(12);
      if (kind !== encoding.h264 && kind !== encoding.tight) return;
      rects.push({
        width: message.readUInt16BE(8),
        height: message.readUInt16BE(10),
        encoding: kind,
        flags: message.readUInt32BE(20),
        data: message.subarray(24),
      });
    };
    stream.on('data', (chunk: Buffer) => {
      const before = held.length;
      held = Buffer.concat([held, chunk]);
      let from = 0;
      for (const { type, end } of parser.push(chunk)) {
        take(type, held.subarray(from, before + end));
        from = before + end;
      }
      held = held.subarray(from);
    });
    stream.write(Buffer.from([1]));
    await until('the size of the screen', () => area.width > 0);
    stream.write(encodeSetPixelFormat(format));
    stream.write(encodeSetEncodings(encodings));
    return { stream, rects, area };
  };

  it('sends video, then exact pixels, and all of it again when asked', async () => {
    const { stream, rects, area } = await watch([
      encoding.h264,
      encoding.tight,
      encoding.fence,
      encoding.continuousUpdates,
    ]);
    await until(
      'exact pixels',
      () => rects.at(-1)?.encoding === encoding.tight,
    );
    const [first] = rects;
    expect(first).toMatchObject({
      width: area.width,
      height: area.height,
      encoding: encoding.h264,
      flags: 2,
    });
    expect(first.data.subarray(0, 4)).toEqual(Buffer.from([0, 0, 0, 1]));
    expect(first.data[4] & 0x1f).toBe(SPS);

    const before = rects.length;
    stream.write(encodeEnableContinuousUpdates(true, area));
    await until('video again', () =>
      rects.slice(before).some(({ flags }) => flags === 2),
    );
    stream.destroy();
  }, 60_000);

  it('leaves the pictures to QEMU for a viewer without H.264', async () => {
    const { stream, rects } = await watch([
      encoding.tight,
      encoding.fence,
      encoding.continuousUpdates,
    ]);
    await until('a picture', () => rects.length > 0);
    expect(rects.every((rect) => rect.encoding === encoding.tight)).toBe(true);
    stream.destroy();
  }, 60_000);
});

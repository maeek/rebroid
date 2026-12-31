// The sound encoder of the images against QEMU: a guest beeps, and a viewer that
// takes Opus gets it, and nothing while the guest is silent. Run with
// `pnpm test:console-integration`.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  ServerMessageParser,
  encodeKeyEvent,
  encodeSetEncodings,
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
const SHIFT = 0xffe1;
const RETURN = 0xff0d;
const DATA = 2;

/** Writes a byte to a port of the PC, which the kernel shows as a file. */
const out = (port: number, octal: string) =>
  `printf '\\${octal}' | dd of=/dev/port bs=1 seek=${port}`;
/** The timer makes 440 Hz of its 1193182, and the speaker takes that. */
const beep = [
  out(0x43, '266'),
  out(0x42, '227'),
  out(0x42, '012'),
  out(0x61, '003'),
].join('; ');
const hush = out(0x61, '000');

describe('the sound encoder against QEMU', () => {
  let harness: ConsoleHarness;

  beforeAll(async () => {
    harness = await startConsoleHarness();
  }, 180_000);
  afterAll(() => harness?.dispose(), 120_000);

  const watch = async (speaker: boolean) => {
    const ref = {
      hostId: harness.hostId,
      uuid: await harness.define(`sound-${speaker}`, {
        vnc: 'socket',
        speaker,
      }),
    };
    await harness.lifecycle.start(ref);
    const { runId } = await harness.console.getConsoleInfo(ref);
    const { stream } = await harness.console.openVnc(ref, runId as number);
    const packets: Buffer[] = [];
    let begun = 0;
    let isOpen = false;
    const parser = new ServerMessageParser();
    let held = Buffer.alloc(0);
    stream.on('data', (chunk: Buffer) => {
      const before = held.length;
      held = Buffer.concat([held, chunk]);
      let from = 0;
      for (const { type, end } of parser.push(chunk)) {
        const message = held.subarray(from, before + end);
        from = before + end;
        if (type === 'serverInit') isOpen = true;
        if (type !== 'qemuAudio') continue;
        if (message.readUInt16BE(2) === DATA) packets.push(message.subarray(8));
        else begun += 1;
      }
      held = held.subarray(from);
    });
    stream.write(Buffer.from([1]));
    await until('the connection', () => isOpen);
    stream.write(encodeSetEncodings([encoding.raw, encoding.opusAudio]));
    const press = (key: number) => {
      stream.write(encodeKeyEvent(true, key));
      stream.write(encodeKeyEvent(false, key));
    };
    /** The guest loses what is typed before its shell and its keyboard driver are there. */
    const awake = async () => {
      let answers = 0;
      for (let tries = 0; answers < 3; tries += 1) {
        if (tries > 60) throw new Error('The guest takes no keys.');
        const before = (await harness.console.screenshot(ref)).pngBase64;
        press(RETURN);
        await sleep(400);
        const after = (await harness.console.screenshot(ref)).pngBase64;
        answers = before === after ? 0 : answers + 1;
      }
    };
    const type = async (line: string) => {
      const keys = [...line].map((key) => key.charCodeAt(0));
      for (const key of [...keys, RETURN]) {
        const isShifted = key === '|'.charCodeAt(0);
        if (isShifted) stream.write(encodeKeyEvent(true, SHIFT));
        press(key);
        if (isShifted) stream.write(encodeKeyEvent(false, SHIFT));
        // Its keyboard holds a few keys only, and the machine is emulated.
        await sleep(40);
      }
    };
    return { stream, packets, begun: () => begun, awake, type };
  };

  it('sends what the guest plays, and nothing while it is silent', async () => {
    const { stream, packets, begun, awake, type } = await watch(true);
    await until('the sound to be offered', () => begun() === 1);
    await awake();
    expect(packets).toEqual([]);
    await type(beep);
    await until('a second of sound', () => packets.length > 50);
    const before = packets.length;
    await sleep(1_000);
    // 50 packets of 20 ms, and less than a tenth of what the samples take.
    expect(packets.length - before).toBeGreaterThan(40);
    expect(packets.length - before).toBeLessThan(60);
    const bytes = packets
      .slice(before)
      .reduce((sum, { length }) => sum + length, 0);
    expect(bytes).toBeGreaterThan(1_000);
    expect(bytes).toBeLessThan(19_200);

    await type(hush);
    await sleep(1_000);
    const after = packets.length;
    await sleep(500);
    expect(packets).toHaveLength(after);
    stream.destroy();
  }, 90_000);

  it('offers none for a machine without a sound card', async () => {
    const { stream, begun } = await watch(false);
    await sleep(1_000);
    expect(begun()).toBe(0);
    stream.destroy();
  }, 60_000);
});

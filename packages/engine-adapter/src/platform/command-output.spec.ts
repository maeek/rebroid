import { it, expect } from 'vitest';
import { CommandOutput } from './command-output';

const maxOutputBytes = 16 * 1024;

it.each([1_000, 60_000])(
  'holds no more than it answers, in frames of %s bytes',
  (size) => {
    const output = new CommandOutput();
    const header = Buffer.alloc(8);
    header[0] = 1;
    header.writeUInt32BE(size, 4);
    const frame = Buffer.concat([header, Buffer.from('x'.repeat(size))]);
    for (let sent = 0; sent < 200_000; sent += size) output.push(frame);

    const chunks = Reflect.get(
      Reflect.get(output, 'stdout') as object,
      'chunks',
    ) as Buffer[];
    const held = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    expect(held).toBeGreaterThanOrEqual(maxOutputBytes);
    expect(held).toBeLessThan(maxOutputBytes + Math.min(size, maxOutputBytes));
    expect(output.result().stdout).toBe('x'.repeat(maxOutputBytes));
  },
);

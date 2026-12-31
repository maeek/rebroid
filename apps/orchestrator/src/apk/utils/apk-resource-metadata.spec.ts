import { it, expect } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { readApkResourceMetadata } from './apk-resource-metadata';
import { readBinaryResourceChunks } from './apk-resource-table.utils';

// Deflated resources.arsc fixture with a shared string pool and three packages
// supplying multiple density configurations for the same resource IDs.
const resources = inflateRawSync(
  Buffer.from(
    '7ZI9TsMwHMV/TqDpwMCUSlWGDMwNE2Jg6AGQQIILuI2BSs6HnBjYmLgFA8fgCIwcgSNwBEiKROUyWEwMeYPlp+fn' +
      '/5P9AvZ4iyAEBAmvQMQ3BBzzg+5MAhwBZ4AGHtdSHKencqF0ml6ZqkiNaiprliplMjGqyYpVXcg609KWyxtlZnV5' +
      'TRx3Sm7knVxolZnKlnkvTKedcCu1VU1my8bWdWValc/uC+26mkJq3bvG4wu7aFetVhAk4iOABwa4EMEBT+uvZQSc' +
      'bJ147tf9r10KHAJz4Ny5xjGFocNHDncM4Y7DI69sc+GRzWvWJg8cvutwvLK9e2XzmbXJvd41SMTl0PdfMfT9b33v' +
      'OvUioN7KNOA/d+oT',
    'base64',
  ),
);

it('resolves the package label and ranks declared icon configurations together', () => {
  expect(readApkResourceMetadata(resources, 0x7f010003, [0x7f010001])).toEqual({
    label: ' Label  from resource ',
    icons: [
      { entryName: 'res/drawable/small.png', score: 5480 },
      { entryName: 'res/drawable/round.png', score: 5210 },
      { entryName: 'res/drawable/round.png', score: 5210 },
    ],
  });
});

it('preserves table order for equally ranked icons and visits overlapping requests once', () => {
  const table = Buffer.from(resources);
  table.write(
    'res/drawable/plain.png',
    table.indexOf('res/drawable/round.png'),
  );
  const [, pkg] = readBinaryResourceChunks(table);
  const [type] = readBinaryResourceChunks(table, pkg.offset + pkg.headerSize);
  // Give slots 1 and 2 different icon paths at the same density and score.
  const values = type.offset + table.readUInt32LE(type.offset + 16);
  const slot = table.readUInt32LE(type.offset + type.headerSize + 2 * 4);
  table.writeUInt32LE(5, values + slot + 12);

  const first = 0x7f010001;
  const second = first + 1;
  const result = readApkResourceMetadata(table, first, [second, first, second]);
  expect(result.label).toBe('res/drawable/plain.png');
  expect(
    result.icons
      .filter((icon) => icon.score === 5160)
      .map((icon) => icon.entryName),
  ).toEqual([
    'res/drawable/plain.png',
    'res/drawable/small.png',
    'res/drawable/plain.png',
  ]);
});

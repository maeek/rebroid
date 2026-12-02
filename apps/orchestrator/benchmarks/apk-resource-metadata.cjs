// Build the orchestrator first. An optional argument selects another built reader.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { performance } = require('node:perf_hooks');
const { readApkResourceMetadata } = require(
  process.argv[2]
    ? resolve(process.argv[2])
    : '../dist/src/apk/utils/apk-resource-metadata.js',
);

function chunk(type, headerBytes, bodyBytes) {
  const buffer = Buffer.alloc((headerBytes + bodyBytes + 3) & ~3);
  buffer.writeUInt16LE(type);
  buffer.writeUInt16LE(headerBytes, 2);
  buffer.writeUInt32LE(buffer.length, 4);
  return buffer;
}

function stringPool(count) {
  const strings = ['Fixture', 'res/mipmap/launcher.png'];
  while (strings.length < count) strings.push('Resource ' + strings.length);
  const start = 28 + strings.length * 4;
  const pool = chunk(
    1,
    28,
    count * 4 + strings.reduce((n, s) => n + s.length + 3, 0),
  );
  pool.writeUInt32LE(count, 8);
  pool.writeUInt32LE(0x100, 16);
  pool.writeUInt32LE(start, 20);
  let pos = start;
  strings.forEach((s, i) => {
    pool.writeUInt32LE(pos - start, 28 + i * 4);
    pool[pos] = pool[pos + 1] = s.length;
    pool.write(s, pos + 2);
    pos += s.length + 3;
  });
  return pool;
}

function fixture(entries, types, strings) {
  const pool = stringPool(strings);
  const chunks = [];
  for (let type = 1; type <= types; type++) {
    const table = chunk(0x201, 84, entries * 20);
    table[8] = type;
    table.writeUInt32LE(entries, 12);
    const values = 84 + entries * 4;
    table.writeUInt32LE(values, 16);
    table.writeUInt32LE(64, 20);
    for (let i = 0; i < entries; i++) {
      table.writeUInt32LE(i * 16, 84 + i * 4);
      const pos = values + i * 16;
      table.writeUInt16LE(8, pos);
      table.writeUInt16LE(8, pos + 8);
      table[pos + 11] = 3;
      let stringIndex = i % strings;
      if (i === entries - 2) stringIndex = 0;
      if (i === entries - 1) stringIndex = 1;
      table.writeUInt32LE(stringIndex, pos + 12);
    }
    chunks.push(table);
  }
  const pkg = chunk(
    0x200,
    288,
    chunks.reduce((n, c) => n + c.length, 0),
  );
  pkg.writeUInt32LE(0x7f, 8);
  Buffer.concat(chunks).copy(pkg, 288);
  const resources = chunk(2, 12, pool.length + pkg.length);
  resources.writeUInt32LE(1, 8);
  pool.copy(resources, 12);
  pkg.copy(resources, 12 + pool.length);
  return resources;
}

for (const [entries, types, strings, batch] of [
  [32, 2, 32, 256],
  [1024, 8, 256, 32],
  [4096, 32, 64, 4],
  [4096, 32, 16384, 4],
]) {
  const resources = fixture(entries, types, strings);
  const icon = 0x7f000000 + types * 0x10000 + entries - 1;
  const read = () => readApkResourceMetadata(resources, icon - 1, [icon]);
  assert.deepEqual(read(), {
    label: 'Fixture',
    icons: [{ entryName: 'res/mipmap/launcher.png', score: 5550 }],
  });
  const samples = [];
  for (let sample = 0; sample < 13; sample++) {
    const start = performance.now();
    for (let i = 0; i < batch; i++) read();
    if (sample >= 4) samples.push(((performance.now() - start) * 1000) / batch);
  }
  console.log(
    entries * types,
    'entries,',
    strings,
    'strings:',
    samples.sort((a, b) => a - b)[4].toFixed(2),
    'µs/lookup',
  );
}

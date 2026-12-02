import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";

const require = createRequire(import.meta.url);
const { DirectAdbConnection } = require(
  process.argv[2]
    ? resolve(process.argv[2])
    : "../dist/modules/scrcpy/direct-adb-connection.js",
);
const CNXN = 0x4e584e43;
const OPEN = 0x4e45504f;
const OKAY = 0x59414b4f;
const WRTE = 0x45545257;

function header(command, localId = 0, length = 0) {
  const bytes = Buffer.alloc(24);
  bytes.writeUInt32LE(command);
  bytes.writeUInt32LE(1, 4);
  bytes.writeUInt32LE(localId, 8);
  bytes.writeUInt32LE(length, 12);
  return bytes;
}

async function benchmark(size, chunkBytes, packets) {
  const connection = new DirectAdbConnection();
  let localId = 0;
  let acknowledgements = 0;
  // Substitute only the wire. Framing, logical stream delivery and ACK encoding run normally.
  connection.transport.write = (bytes) => {
    const command = bytes.readUInt32LE(0);
    if (command === OPEN) localId = bytes.readUInt32LE(4);
    if (command === OKAY) acknowledgements++;
    return true;
  };
  connection.handleTransportData(header(CNXN));
  const pending = connection.open("localabstract:fixture", "video");
  connection.handleTransportData(header(OKAY, localId));
  const stream = await pending;
  const payload = Buffer.alloc(size);
  for (let i = 0; i < size; i++) payload[i] = i % 251;
  const frame = Buffer.concat([header(WRTE, localId, size), payload]);
  const chunks = [];
  for (let i = 0; i < frame.length; i += chunkBytes) {
    chunks.push(frame.subarray(i, i + chunkBytes));
  }
  let deliveries = 0;
  stream.on("data", (bytes) => {
    if (deliveries === 0) assert.deepEqual(bytes, payload);
    deliveries++;
  });

  const samples = [];
  for (let sample = 0; sample < 11; sample++) {
    const start = performance.now();
    for (let i = 0; i < packets; i++) {
      for (const chunk of chunks) connection.handleTransportData(chunk);
    }
    if (sample >= 2)
      samples.push(((performance.now() - start) * 1000) / packets);
  }
  assert.equal(deliveries, 11 * packets);
  assert.equal(acknowledgements, deliveries);
  connection.destroy();
  return samples.sort((a, b) => a - b)[4];
}

for (const [size, chunkBytes, packets] of [
  [4096, 65536, 2000],
  [65536, 16384, 100],
  [1048576, 65536, 16],
  [1048576, 1460, 4],
  [1048576, 512, 2],
]) {
  const median = await benchmark(size, chunkBytes, packets);
  console.log(
    `${size} payload bytes, ${chunkBytes} bytes/read: ${median.toFixed(2)} µs/packet`,
  );
}

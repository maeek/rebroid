import assert from "node:assert/strict";
import test from "node:test";

let processorClass;
// The worklet registers its processor once, when the module first loads.
async function loadProcessor() {
  if (processorClass) return processorClass;
  globalThis.sampleRate = 48_000;
  globalThis.AudioWorkletProcessor = class {
    constructor() {
      this.port = { onmessage: null };
    }
  };
  globalThis.registerProcessor = (_name, candidate) => {
    processorClass = candidate;
  };
  await import(
    new URL(
      "../dist/modules/display/viewer/assets/display-audio-worklet.js",
      import.meta.url,
    )
  );
  return processorClass;
}

test("audio worklet bounds latency, drops oldest audio, and emits silence on underflow", async () => {
  const Processor = await loadProcessor();
  const processor = new Processor();
  const channel = new MessageChannel();
  const reports = [];
  channel.port2.onmessage = (event) => reports.push(event.data);
  channel.port2.start();
  processor.port.onmessage({
    data: { type: "connect", port: channel.port1 },
  });

  const frames = 4_000;
  const left = new Float32Array(frames).fill(0.5);
  const right = new Float32Array(frames).fill(-0.5);
  channel.port2.postMessage(
    {
      type: "pcm",
      timestampUs: 1_000_000,
      sampleRate: 48_000,
      numberOfFrames: frames,
      numberOfChannels: 2,
      discontinuity: true,
      planes: [left.buffer, right.buffer],
    },
    [left.buffer, right.buffer],
  );
  await new Promise((resolve) => setImmediate(resolve));

  const output = [[new Float32Array(128), new Float32Array(128)]];
  processor.process([], output);
  assert.equal(output[0][0][0], 0.5);
  assert.equal(output[0][1][0], -0.5);
  assert.equal(
    reports.some((report) => report.type === "audio-drops"),
    true,
  );

  channel.port2.postMessage({ type: "reset" });
  await new Promise((resolve) => setImmediate(resolve));
  const silence = [
    [new Float32Array(128).fill(1), new Float32Array(128).fill(1)],
  ];
  processor.process([], silence);
  assert.equal(
    silence[0][0].every((value) => value === 0),
    true,
  );
  assert.equal(
    silence[0][1].every((value) => value === 0),
    true,
  );
  channel.port2.close();
});

test("audio worklet carries its playhead across skipped silence without adding latency", async () => {
  const Processor = await loadProcessor();
  const processor = new Processor();
  const channel = new MessageChannel();
  const playheads = [];
  channel.port2.onmessage = (event) => {
    if (event.data.type === "playhead") playheads.push(event.data);
  };
  channel.port2.start();
  processor.port.onmessage({ data: { type: "connect", port: channel.port1 } });

  const send = async (timestampUs, fill, discontinuity = false) => {
    const left = new Float32Array(960).fill(fill);
    const right = new Float32Array(960).fill(fill);
    channel.port2.postMessage(
      {
        type: "pcm",
        timestampUs,
        sampleRate: 48_000,
        numberOfFrames: 960,
        numberOfChannels: 2,
        discontinuity,
        planes: [left.buffer, right.buffer],
      },
      [left.buffer, right.buffer],
    );
    await new Promise((resolve) => setImmediate(resolve));
  };
  const play = (quanta) => {
    const blocks = [];
    for (let index = 0; index < quanta; index += 1) {
      const output = [[new Float32Array(128), new Float32Array(128)]];
      processor.process([], output);
      blocks.push(output[0][0]);
    }
    return blocks;
  };

  try {
    await send(0, 0.25, true);
    await send(20_000, 0.25);
    // 40 ms queued; 11 render quanta play 1,408 frames and leave 512.
    play(11);
    // One 20 ms frame of silence was skipped: the next packet starts at 60 ms.
    await send(60_000, 0.75);
    const samples = [];
    let quanta = 11;
    for (let index = 1; quanta < 38; index += 1) {
      const count = index % 2 ? 8 : 7;
      for (const block of play(count)) samples.push(...block);
      quanta += count;
      await send(60_000 + index * 20_000, 0.75);
    }

    // Zeros fill only the queue's shortfall below its 30 ms target, so the
    // gap adds no latency: the new audio starts exactly one target later.
    const firstLoud = samples.indexOf(0.75);
    assert.equal(firstLoud, 1_440);
    assert.equal(
      samples.slice(512, firstLoud).every((value) => value === 0),
      true,
    );
    // The playhead reports the media time of the sample playing: 4,864 frames
    // played, of which 2,848 come before the 60 ms packet, is 102 ms.
    const playhead = playheads[0];
    assert.ok(playhead);
    assert.ok(Math.abs(playhead.timestampUs - 102_000) < 1);
  } finally {
    channel.port2.close();
  }
});

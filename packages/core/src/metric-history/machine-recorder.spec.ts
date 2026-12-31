import { afterEach, beforeEach, test } from "vitest";
import assert from "node:assert/strict";
import type { MachineStats } from "../virtual-machines/stats";
import { MachineRecorder } from "./machine-recorder";
import {
  machineMetricTable,
  machineUsageBetween,
  type MachineReading,
} from "./machine-usage";
import { openMetricFile } from "./metric-file";

const a = "00000000-0000-4000-8000-00000000000a";
const b = "00000000-0000-4000-8000-00000000000b";
const mebibyte = 1_024 ** 2;

/** What a machine with two CPUs counted after so many seconds of steady use. */
const after = (
  seconds: number,
  changes: Partial<MachineStats> = {},
): MachineStats => ({
  sampledAtMs: seconds * 1_000,
  cpuTimeNs: seconds * 0.5e9,
  vcpus: 2,
  memory: {
    currentBytes: null,
    maximumBytes: null,
    availableBytes: 1_024 * mebibyte,
    usedBytes: 300.4 * mebibyte,
    residentBytes: 1,
  },
  disks: [
    {
      target: "vda",
      readBytes: seconds * 100,
      writeBytes: seconds * 10,
      readRequests: 0,
      writeRequests: 0,
    },
  ],
  interfaces: [],
  ...changes,
});

let database: ReturnType<typeof openMetricFile>;
let measured: MachineReading[];
let recorder: MachineRecorder;
beforeEach(() => {
  database = openMetricFile(":memory:");
  recorder = new MachineRecorder(
    database,
    () => ({ keepHistory: true, sampleSeconds: 30, retentionDays: 7 }),
    { measure: () => Promise.resolve(measured) },
  );
});
afterEach(() => database.close());

test("keeps what each machine used, in whole numbers", async () => {
  const now = Date.now();
  measured = [
    { uuid: a, stats: after(100) },
    { uuid: b, stats: after(100) },
  ];
  await recorder.sample(new Date(now - 60_000));
  measured = [{ uuid: a, stats: after(130) }];
  await recorder.sample(new Date(now - 30_000));

  const { history } = await recorder.metrics(a, "1h");
  assert.deepEqual(history.cpuPercent, [null, 25]);
  assert.deepEqual(history.memoryBytes, [300 * mebibyte, 300 * mebibyte]);
  assert.deepEqual(history.readBytesPerSecond, [null, 100]);
  // It has no interface, which is not one that is idle.
  assert.deepEqual(history.receivedBytesPerSecond, [null, null]);
  assert.equal((await recorder.metrics(b, "1h")).at.length, 1);
  const [stored] = await database.query<{ types: string }>(
    `SELECT typeof(subject) || typeof(cpuPercent) || typeof(memoryBytes) AS types
     FROM ${machineMetricTable} WHERE cpuPercent IS NOT NULL`,
  );
  assert.equal(stored.types, "integerintegerinteger");
});

test("says nothing about a machine that was never measured", async () => {
  measured = [{ uuid: a, stats: after(100) }];
  await recorder.sample();
  assert.deepEqual((await recorder.metrics(b, "1h")).at, []);
});

test("counts only devices that were there before, and none after a restart", () => {
  const [vda] = after(130).disks;
  const plugged = after(130, {
    disks: [vda, { ...vda, target: "vdb", readBytes: 1e9 }],
  });
  assert.equal(
    machineUsageBetween(after(100), plugged, 90).readBytesPerSecond,
    100,
  );
  const restarted = { ...after(1), sampledAtMs: 130_000 };
  const usage = machineUsageBetween(after(100), restarted, 90);
  assert.deepEqual([usage.cpuPercent, usage.readBytesPerSecond], [null, null]);
});

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { hostMetricsSchema, type MetricSettings } from "../contracts/metrics";
import { openMetricFile } from "../metric-history/metric-file";
import type { HostReading } from "./host-reading";
import { HostRecorder } from "./host-recorder";

/** A reading `step` samples after the first one, on a host that is half busy. */
const readingAt = (step: number): HostReading => ({
  uptimeSeconds: 1_000 + step * 30,
  cpu: { count: 4, busyTicks: 5_000 * step, totalTicks: 10_000 * step },
  memory: { totalBytes: 1_000, availableBytes: 400 },
  load: [1, 2, 3],
  network: { receivedBytes: 3_000 * step, sentBytes: 300 * step },
  disks: [
    { device: "/dev/sda1", usedBytes: 10, totalBytes: 100 },
    { device: "tank", usedBytes: 20, totalBytes: 200 },
  ],
  temperatures: [
    { kind: "cpu", sensor: "k10temp Tctl", celsius: 61 },
    { kind: "cpu", sensor: "k10temp Tdie", celsius: 51 },
    { kind: "disk", sensor: "nvme Composite", celsius: 40 },
  ],
});

const now = Date.now();
let database: ReturnType<typeof openMetricFile>;
let recorder: HostRecorder;
let settings: MetricSettings;
let reading: HostReading;
beforeEach(() => {
  database = openMetricFile(":memory:");
  reading = readingAt(0);
  settings = { keepHistory: true, sampleSeconds: 30, retentionDays: 7 };
  recorder = new HostRecorder(
    database,
    () => settings,
    () => Promise.resolve(reading),
  );
});
afterEach(() => database.close());

const sample = (step: number, stepsAgo: number) => {
  reading = readingAt(step);
  return recorder.sample(new Date(now - stepsAgo * 30_000));
};

test("measures the host between two readings", async () => {
  await sample(0, 1);
  await sample(1, 0);
  const metrics = await recorder.metrics("1h");
  assert.deepEqual(hostMetricsSchema.parse(metrics), metrics);
  assert.equal(metrics.state, "measured");
  assert.equal(metrics.retentionDays, 7);
  assert.equal(metrics.at.length, 2);
  assert.deepEqual(metrics.history.cpuPercent, [null, 50]);
  assert.deepEqual(metrics.history.gpuCelsius, [null, null]);
  const { now: usage } = metrics;
  assert.ok(usage);
  assert.equal(usage.memoryUsedBytes, 600);
  assert.equal(usage.diskUsedBytes, 30);
  assert.equal(usage.receivedBytesPerSecond, 100);
  assert.equal(usage.sentBytesPerSecond, 10);
  assert.equal(usage.cpuCelsius, 51);
  assert.equal(usage.diskCelsius, 40);
});

test("does not invent a rate after the host started again", async () => {
  await sample(4, 1);
  await sample(1, 0);
  const { now: usage } = await recorder.metrics("1h");
  assert.equal(usage?.cpuPercent, null);
  assert.equal(usage?.receivedBytesPerSecond, null);
  assert.equal(usage?.memoryUsedBytes, 600);
});

test("shows the history that an earlier start left", async () => {
  await sample(0, 1);
  const again = new HostRecorder(
    database,
    () => settings,
    () => Promise.resolve(reading),
  );
  const { state, now: usage, at } = await again.metrics("1h");
  assert.deepEqual([state, usage, at.length], ["waiting", null, 1]);
});

test("measures more often or less often as the settings say", async () => {
  settings = { ...settings, sampleSeconds: 60 };
  await sample(0, 2);
  await sample(2, 0);
  const metrics = await recorder.metrics("1h");
  assert.equal(metrics.bucketSeconds, 60);
  assert.deepEqual(metrics.history.cpuPercent, [null, 50]);
});

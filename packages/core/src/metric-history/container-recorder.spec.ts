import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ContainerRecorder } from "./container-recorder";
import type { ContainerReading } from "./container-usage";
import { openMetricFile } from "./metric-file";

const readingOf = (
  id: string,
  seconds: number,
  changes: Partial<ContainerReading> = {},
): ContainerReading => ({
  id,
  cpuUsagePercent: 12,
  memoryUsageBytes: 500,
  memoryLimitBytes: 1_000,
  networkRxBytes: seconds * 10,
  networkTxBytes: seconds * 20,
  blockReadBytes: seconds * 30,
  blockWrittenBytes: seconds * 40,
  collectedAt: new Date(Date.UTC(2026, 0, 1) + seconds * 1_000).toISOString(),
  ...changes,
});

const now = Date.now();
let database: ReturnType<typeof openMetricFile>;
let recorder: ContainerRecorder;
let containers: { id: string; names: string[] }[];
let measure: () => Promise<ContainerReading[]>;
beforeEach(() => {
  database = openMetricFile(":memory:");
  containers = [{ id: "one", names: ["web"] }];
  measure = () => Promise.resolve([readingOf("one", 0)]);
  recorder = new ContainerRecorder(database, 7, {
    list: () => Promise.resolve(containers),
    measure: () => measure(),
  });
});
afterEach(() => database.close());

const sampleAt = (stepsAgo: number) =>
  recorder.sample(new Date(now - stepsAgo * 30_000));

test("works out rates between two measurements of one container", async () => {
  await sampleAt(1);
  measure = () => Promise.resolve([readingOf("one", 30)]);
  await sampleAt(0);
  const { history, retentionDays } = await recorder.metrics("web", "1h");
  assert.equal(retentionDays, 7);
  assert.deepEqual(history, {
    cpuPercent: [12, 12],
    memoryBytes: [500, 500],
    memoryLimitBytes: [1_000, 1_000],
    receivedBytesPerSecond: [null, 10],
    sentBytesPerSecond: [null, 20],
    readBytesPerSecond: [null, 30],
    writtenBytesPerSecond: [null, 40],
  });
});

test("continues the history of a container that was replaced", async () => {
  await sampleAt(1);
  containers = [{ id: "two", names: ["web"] }];
  measure = () =>
    Promise.resolve([readingOf("two", 30, { cpuUsagePercent: 40 })]);
  await sampleAt(0);
  const { history } = await recorder.metrics("web", "1h");
  assert.deepEqual(history.cpuPercent, [12, 40]);
  // The counters are another container's.
  assert.deepEqual(history.receivedBytesPerSecond, [null, null]);
});

test("tells what the running containers use now", async () => {
  assert.deepEqual(recorder.usage(), []);
  await sampleAt(0);
  assert.deepEqual(recorder.usage(), [
    { id: "one", cpuPercent: 12, memoryBytes: 500 },
  ]);
});

test("drops old samples while the engine is away", async () => {
  await sampleAt(9 * 2_880);
  measure = () => Promise.reject(new Error("no engine"));
  await assert.rejects(sampleAt(0), /no engine/);
  assert.deepEqual(
    await database.query("SELECT * FROM container_metric_samples"),
    [],
  );
});

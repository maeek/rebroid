import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { hostMetricColumns, hostMetricTable } from "../host-metrics/host-usage";
import type { HostMetricColumn } from "../host-metrics/host-usage";
import { openMetricFile } from "./metric-file";
import { MetricSamples, type Sample } from "./metric-samples";

const day = 86_400;
// The start of a day, and so of every kind of point.
const start = 20_000 * day;
const nothing = Object.fromEntries(
  hostMetricColumns.map((name) => [name, null]),
) as Sample<HostMetricColumn>;

const settings = {
  keepHistory: true,
  sampleSeconds: 30,
  retentionDays: 7,
} as const;

let database: ReturnType<typeof openMetricFile>;
let samples: MetricSamples<HostMetricColumn>;
beforeEach(() => {
  database = openMetricFile(":memory:");
  samples = new MetricSamples(database, hostMetricTable, hostMetricColumns);
});
afterEach(() => database.close());

const add = (at: number, cpuPercent: number | null, subject = "a") =>
  samples.add(
    at,
    new Map([[subject, { ...nothing, cpuPercent, load1: 1 }]]),
    settings,
  );
const kept = async () =>
  (
    await database.query<{ at: number }>(
      `SELECT DISTINCT at FROM ${hostMetricTable} ORDER BY at`,
    )
  ).map(({ at }) => at - start);

test("answers with averages, and leaves out times without a sample", async () => {
  await add(start + 1, 10);
  await add(start + 31, 30);
  await add(start + 60, null);
  await add(start + 300, 50);
  await add(start + 1, 99, "b");
  const window = { from: start, to: start + 600, bucketSeconds: 60 };
  const { at, history } = await samples.read("a", window);
  assert.deepEqual(at, [start, start + 60, start + 300]);
  assert.deepEqual(history.cpuPercent, [20, null, 50]);
  assert.deepEqual(history.load1, [1, 1, 1]);
});

test("keeps every sample as it was measured until it is too old", async () => {
  for (const subject of ["a", "b", "c"]) {
    await add(start, 10, subject);
    await add(start + 30, 20, subject);
    await add(start + 6 * day, 30, subject);
  }
  await samples.prune(start + 6 * day, 7);
  assert.deepEqual(await kept(), [0, 30, 6 * day]);
  await samples.prune(start + 7 * day + 30, 7);
  assert.deepEqual(await kept(), [30, 6 * day]);
});

test("looks for old samples once an hour", async () => {
  await samples.prune(start + 2 * day, 1);
  await add(start, 10);
  await samples.prune(start + 2 * day + 3_599, 1);
  assert.deepEqual(await kept(), [0]);
  await samples.prune(start + 2 * day + 3_600, 1);
  assert.deepEqual(await kept(), []);
});

test("does nothing without samples", async () => {
  await samples.add(start, new Map(), settings);
  await samples.prune(start, 7);
  const window = { from: start, to: start + 600, bucketSeconds: 30 };
  assert.deepEqual((await samples.read("a", window)).at, []);
});

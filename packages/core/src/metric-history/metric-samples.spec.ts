import { test, beforeEach, afterEach } from "vitest";
import assert from "node:assert/strict";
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

test("looks for old samples once an hour", async () => {
  await samples.prune(start + 2 * day, 1);
  await add(start, 10);
  await samples.prune(start + 2 * day + 3_599, 1);
  assert.deepEqual(await kept(), [0]);
  await samples.prune(start + 2 * day + 3_600, 1);
  assert.deepEqual(await kept(), []);
});

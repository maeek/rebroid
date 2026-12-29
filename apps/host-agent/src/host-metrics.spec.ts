import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { AgentLog } from "@rebroid/agent-protocol";
import {
  containerMetricsSchema,
  hostMetricsSchema,
} from "@rebroid/core/contracts/metrics";
import type { HostReading } from "@rebroid/core/host-metrics/host-reading";
import { hostMetrics, type HostMetricsOptions } from "./host-metrics";

const reading: HostReading = {
  uptimeSeconds: 5,
  cpu: { count: 4, busyTicks: 1, totalTicks: 2 },
  memory: { totalBytes: 1_000, availableBytes: 400 },
  load: [1, 2, 3],
  network: null,
  disks: [],
  temperatures: [{ kind: "cpu", sensor: "k10temp Tctl", celsius: 61 }],
};
const containers = {
  list: () => Promise.resolve([{ id: "one", names: ["web"] }]),
  measure: () =>
    Promise.resolve([
      {
        id: "one",
        cpuUsagePercent: 12,
        memoryUsageBytes: 500,
        memoryLimitBytes: null,
        networkRxBytes: 1,
        networkTxBytes: 1,
        blockReadBytes: 1,
        blockWrittenBytes: 1,
        collectedAt: new Date().toISOString(),
      },
    ]),
};

const setup = async (t: TestContext, stateDir?: string) => {
  const directory =
    stateDir ?? (await mkdtemp(join(tmpdir(), "rebroid-agent-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const warnings: unknown[] = [];
  const log: AgentLog = {
    debug: () => undefined,
    info: () => undefined,
    warn: (message) => void warnings.push(message),
    error: () => undefined,
  };
  const open = (changes: Partial<HostMetricsOptions> = {}) =>
    hostMetrics({
      hostId: "own",
      stateDir: directory,
      retentionDays: 7,
      containers,
      log,
      read: () => Promise.resolve(reading),
      ...changes,
    });
  return { directory, warnings, open };
};

const operationOf = (
  { service }: ReturnType<typeof hostMetrics>,
  name: string,
) => {
  const operation = service.operations[name];
  assert.equal(operation.kind, "read");
  return operation as Extract<typeof operation, { kind: "read" | "change" }>;
};
const ask = (
  metrics: ReturnType<typeof hostMetrics>,
  name: string,
  ...args: unknown[]
) => {
  const { input, run } = operationOf(metrics, name);
  return run(input.parse(["own", ...args]), new AbortController().signal);
};

test("keeps what it measured over a restart", async (t) => {
  const { open } = await setup(t);
  const first = open();
  await first.host.sample();
  await first.engine?.sample();
  assert.deepEqual(await ask(first, "host.containerUsage"), [
    { id: "one", cpuPercent: 12, memoryBytes: 500 },
  ]);
  first.stop();

  const second = open();
  const host = hostMetricsSchema.parse(await ask(second, "host.metrics", "1h"));
  assert.deepEqual(host.history.cpuCelsius, [61]);
  const web = containerMetricsSchema.parse(
    await ask(second, "host.containerMetrics", "web", "1h"),
  );
  assert.deepEqual(web.history.cpuPercent, [12]);
  second.stop();
});

test("answers for its own host and known ranges only", async (t) => {
  const { open } = await setup(t);
  const metrics = open();
  const { input } = operationOf(metrics, "host.metrics");
  assert.equal(input.safeParse(["own", "7d"]).success, true);
  assert.equal(input.safeParse(["other", "7d"]).success, false);
  assert.equal(input.safeParse(["own", "1h; DROP TABLE x"]).success, false);
  metrics.stop();
});

test("measures without an engine, and without a place for the history", async (t) => {
  const { directory, open, warnings } = await setup(t);
  // A folder is where the file should be.
  await mkdir(join(directory, "metrics.sqlite"));
  const metrics = open({ containers: null });
  await metrics.host.sample();
  const { state, at } = hostMetricsSchema.parse(
    await ask(metrics, "host.metrics", "1h"),
  );
  assert.deepEqual([state, at.length, warnings.length], ["measured", 1, 1]);
  assert.deepEqual(await ask(metrics, "host.containerUsage"), []);
  await assert.rejects(ask(metrics, "host.containerMetrics", "web", "1h"));
  metrics.stop();
  assert.deepEqual(await readdir(directory), ["metrics.sqlite"]);
});

test("a failure does not name a file of the host", async (t) => {
  const { open } = await setup(t);
  const metrics = open();
  const wire = metrics.service.encodeError(
    new Error("ENOENT: /proc/stat"),
    "host.metrics",
  );
  assert.doesNotMatch(JSON.stringify(wire), /proc/);
  metrics.stop();
});

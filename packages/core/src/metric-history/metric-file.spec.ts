import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openMetricFile } from "./metric-file";

test("keeps the samples of an earlier version, and adds the columns it lacked", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "metric-file-"));
  t.onTestFinished(() => rm(directory, { recursive: true }));
  const path = join(directory, "metrics.sqlite");
  const earlier = new DatabaseSync(path);
  earlier.exec(`CREATE TABLE host_metric_samples (
    subject text NOT NULL, at integer NOT NULL, cpuPercent real,
    PRIMARY KEY (subject, at)) WITHOUT ROWID;
    INSERT INTO host_metric_samples VALUES ('host', 30, 12)`);
  earlier.close();
  for (const _start of [1, 2]) {
    const database = openMetricFile(path);
    assert.deepEqual(
      (
        await database.query(
          "SELECT cpuPercent, cpuCelsius FROM host_metric_samples",
        )
      ).map((row) => ({ ...(row as object) })),
      [{ cpuPercent: 12, cpuCelsius: null }],
    );
    database.close();
  }
});

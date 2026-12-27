import assert from "node:assert/strict";
import { test } from "node:test";
import { maxServiceLogTail } from "../logging/service-log-tail";
import { serviceLogsQuerySchema, updateLogLevelsSchema } from "./logging";

test("a change sets each service once", () => {
  const web = { service: "web", level: "debug" };
  assert.deepEqual(updateLogLevelsSchema.parse({ services: [web] }), {
    services: [web],
  });
  for (const services of [
    [],
    [web, { ...web, level: "warn" }],
    [{ ...web, service: "unknown" }],
    [{ ...web, level: "trace" }],
  ])
    assert.equal(updateLogLevelsSchema.safeParse({ services }).success, false);
});

test("a read of the logs takes numbers as a query sends them", () => {
  assert.deepEqual(
    serviceLogsQuerySchema.parse({ tail: "500", sinceSeconds: "60" }),
    { tail: 500, sinceSeconds: 60 },
  );
  assert.deepEqual(serviceLogsQuerySchema.parse({}), {});
  for (const tail of ["0", "1.5", "x", String(maxServiceLogTail + 1)])
    assert.equal(serviceLogsQuerySchema.safeParse({ tail }).success, false);
});

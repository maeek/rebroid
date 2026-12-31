import { test } from "vitest";
import assert from "node:assert/strict";
import type { z } from "zod";
import { containerChangesSchema } from "./docker";

const accepts = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.deepEqual(schema.parse(value), value, JSON.stringify(value));
};
const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

const published = {
  containerPort: 80,
  protocol: "tcp",
  hostIp: null,
  hostPort: 8080,
};
const mount = {
  type: "volume",
  source: "data",
  target: "/data",
  readOnly: false,
};

test("an edit names only what is different", () => {
  accepts(containerChangesSchema, [
    {},
    { env: { set: { TZ: "", "my.var": "a=b\nc" }, remove: ["OLD"] } },
    { ports: [] },
    { ports: [published, { ...published, hostIp: "::", hostPort: null }] },
    {
      mounts: [
        mount,
        { ...mount, source: null },
        { ...mount, type: "bind", source: "/" },
        { ...mount, type: "bind", source: "/srv/my data" },
        { ...mount, type: "tmpfs", source: null, target: "/a/..b/" },
      ],
    },
    { limits: { memoryBytes: null, nanoCpus: null } },
    { limits: { memoryBytes: 6_291_456, nanoCpus: 10_000_000 } },
    { restartPolicy: { name: "on-failure", maximumRetries: 3 } },
  ]);
  refuses(containerChangesSchema, [
    { privileged: true },
    { env: { set: {} } },
    { env: { set: { "": "a" }, remove: [] } },
    { env: { set: { "A=B": "a" }, remove: [] } },
    { env: { set: { "A B": "a" }, remove: [] } },
    { env: { set: { A: "a\0b" }, remove: [] } },
    { env: { set: { A: 1 }, remove: [] } },
    { ports: [{ ...published, containerPort: 0 }] },
    { ports: [{ ...published, containerPort: "80-90" }] },
    { ports: [{ ...published, hostPort: 65_536 }] },
    { ports: [{ ...published, hostIp: "" }] },
    { ports: [{ ...published, protocol: "icmp" }] },
    { mounts: [{ ...mount, target: "/" }] },
    { mounts: [{ ...mount, target: "data" }] },
    { mounts: [{ ...mount, target: "/data/../etc" }] },
    { mounts: [{ ...mount, target: "/a:/b" }] },
    { mounts: [{ ...mount, source: "../data" }] },
    { mounts: [{ ...mount, source: "/srv" }] },
    { mounts: [{ ...mount, type: "bind", source: "srv" }] },
    { mounts: [{ ...mount, type: "bind", source: null }] },
    { mounts: [{ ...mount, type: "bind", source: "/srv:/x" }] },
    { mounts: [{ ...mount, type: "tmpfs", source: "data" }] },
    { limits: { memoryBytes: 6_291_455, nanoCpus: null } },
    { limits: { memoryBytes: null, nanoCpus: 9_999_999 } },
    { limits: { memoryBytes: null } },
    { restartPolicy: { name: "sometimes", maximumRetries: 0 } },
  ]);
});

test("a refused variable is named without its value", () => {
  const { error } = containerChangesSchema.safeParse({
    env: { set: { PASSWORD: "hunter2\0" }, remove: [] },
  });
  assert.match(JSON.stringify(error?.issues), /PASSWORD/);
  assert.doesNotMatch(JSON.stringify(error?.issues), /hunter2/);
});

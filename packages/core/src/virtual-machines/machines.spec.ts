import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createMachineSnapshotSchema,
  machineDetailResponseSchema,
  machineListSchema,
  machineSnapshotSchema,
  setMachineAutostartSchema,
} from "./machines";
import { changed } from "./testing/bodies";

const accepts = (
  schema: { safeParse(value: unknown): { success: boolean } },
  value: unknown,
) => schema.safeParse(value).success;

test("an autostart request is one flag", () => {
  assert.equal(accepts(setMachineAutostartSchema, { enabled: false }), true);
  for (const body of [
    {},
    { enabled: null },
    { enabled: "yes" },
    { enabled: true, more: 1 },
  ])
    assert.equal(
      accepts(setMachineAutostartSchema, body),
      false,
      JSON.stringify(body),
    );
});

test("a snapshot request takes a libvirt-safe name and a trimmed description", () => {
  assert.deepEqual(
    createMachineSnapshotSchema.parse({
      name: "a".repeat(64),
      description: ` ${"x".repeat(500)} `,
    }),
    { name: "a".repeat(64), description: "x".repeat(500) },
  );
  assert.equal(
    accepts(createMachineSnapshotSchema, { name: "before-1.0_a" }),
    true,
  );
  for (const body of [
    {},
    { name: "" },
    { name: "-a" },
    { name: " a" },
    { name: "a/b" },
    { name: "a".repeat(65) },
    { name: "a", description: null },
    { name: "a", description: "x".repeat(501) },
    { name: "a", more: 1 },
  ])
    assert.equal(
      accepts(createMachineSnapshotSchema, body),
      false,
      JSON.stringify(body),
    );
});

const host = {
  hostId: "a",
  name: "A",
  kind: "local",
  state: "connected",
  available: true,
  stale: false,
  refreshedAt: null,
};
const summary = {
  hostId: "a",
  uuid: "u",
  name: "made elsewhere".repeat(10),
  state: "paused",
  stateReason: "user",
  vcpus: null,
  memoryBytes: null,
  firmware: null,
  autostart: false,
  persistent: false,
  restartNeeded: false,
  ownerUserId: null,
  tags: [],
  note: "",
  displayName: null,
  icon: null,
  osIcon: null,
};

test("a machine made elsewhere is read, without what it does not know", () => {
  const list = { hosts: [host], machines: [summary] };
  assert.deepEqual(
    machineListSchema.parse(
      changed({ ...list, more: 1 }, ["machines.0.more", 1]),
    ),
    list,
  );
  const detail = {
    host,
    machine: {
      ...summary,
      warning: { code: "xml-unreadable", message: "m" },
      disks: [
        { target: "vda", bus: null, device: "disk", source: null },
        {
          target: "vdb",
          bus: "virtio",
          device: "lun",
          source: { kind: "network", protocol: "rbd", name: null },
        },
      ],
      interfaces: [
        { mac: "", model: null, attachment: { kind: "other", type: "user" } },
      ],
      graphics: [
        { type: "spice", listen: { kind: "address", address: "", port: null } },
      ],
    },
  };
  assert.deepEqual(
    machineDetailResponseSchema.parse(
      changed(detail, ["machine.disks.1.source.secret", "x"]),
    ),
    detail,
  );
});

test("a state reason that is not listed does not fail the list", () => {
  const machines = [{ ...summary, stateReason: "newer" }];
  assert.deepEqual(machineListSchema.parse({ hosts: [], machines }), {
    hosts: [],
    machines,
  });
  assert.ok(
    !machineListSchema.safeParse({
      hosts: [],
      machines: [{ ...summary, stateReason: null }],
    }).success,
  );
});

test("a snapshot says what it lacks with null", () => {
  const snapshot = {
    name: "before update",
    description: null,
    createdAtMs: null,
    state: "disk-snapshot",
    parent: null,
    current: true,
    memory: "none",
    disks: [{ target: "vda", location: "external" }],
  };
  assert.deepEqual(machineSnapshotSchema.parse(snapshot), snapshot);
  for (const field of ["description", "createdAtMs", "parent"])
    assert.ok(
      !machineSnapshotSchema.safeParse(changed(snapshot, [field, undefined]))
        .success,
      field,
    );
});

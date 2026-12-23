import assert from "node:assert/strict";
import { test } from "node:test";
import { pulseLimits } from "./limits";
import {
  machineCompatibilitySchema,
  machineHealthSchema,
  machineStatsResponseSchema,
  pulsesRequestSchema,
  pulsesResponseSchema,
} from "./stats";
import { accepted, changed } from "./testing/bodies";

// Libvirt's own UUIDs need not be of an RFC variant.
const uuid = "11111111-1111-1111-1111-111111111111";
const machine = { hostId: "local", uuid, history: true };
const host = { hostId: "local", history: false };

test("a usage read trims the host ids", () => {
  assert.deepEqual(
    pulsesRequestSchema.parse({
      machines: [{ hostId: " local ", uuid }],
      hosts: [{ hostId: " local " }],
    }),
    { machines: [{ hostId: "local", uuid }], hosts: [{ hostId: "local" }] },
  );
});

test("a usage read names a limited number of machines and hosts", () => {
  const { maxMachines, maxHosts } = pulseLimits;
  assert.deepEqual(
    accepted(pulsesRequestSchema, { machines: [machine], hosts: [host] }, [
      ["machines", []],
      ["machines", Array(maxMachines).fill(machine)],
      ["machines.0.history", undefined],
      ["hosts", undefined],
      ["hosts", Array(maxHosts).fill(host)],
      ["hosts.0.history", undefined],
      ["machines", undefined],
      ["machines", Array(maxMachines + 1).fill(machine)],
      ["machines.0.hostId", " "],
      ["machines.0.hostId", "x".repeat(129)],
      ["machines.0.uuid", "-".repeat(36)],
      ["machines.0.history", null],
      ["machines.0.more", 1],
      ["hosts", null],
      ["hosts", Array(maxHosts + 1).fill(host)],
      ["hosts.0.history", null],
      ["hosts.0.uuid", uuid],
      ["more", 1],
    ]),
    [
      "machines",
      "machines",
      "machines.0.history",
      "hosts",
      "hosts",
      "hosts.0.history",
    ],
  );
});

test("recent usage keeps what is unknown, with or without the stored points", () => {
  const nothing = {
    at: null,
    cpu: null,
    memory: null,
    memoryUsedBytes: null,
    memoryTotalBytes: null,
  };
  const history = { at: [1, 2], cpu: [0, 1.5], memory: [null, 0.5] };
  const answer = {
    machines: [{ ...nothing, hostId: "a", uuid, history }],
    hosts: [{ ...nothing, hostId: "a" }],
  };
  assert.deepEqual(
    pulsesResponseSchema.parse(
      changed({ ...answer, more: 1 }, ["machines.0.history.more", 1]),
    ),
    answer,
  );
});

test("a stopped machine has no sample", () => {
  const answer = {
    host: {
      hostId: "a",
      name: "A",
      kind: "agent",
      state: "connecting",
      available: false,
      stale: true,
      refreshedAt: null,
    },
    stats: null,
  };
  assert.deepEqual(machineStatsResponseSchema.parse(answer), answer);
  assert.ok(
    !machineStatsResponseSchema.safeParse({ host: answer.host }).success,
  );
});

test("a value the host does not report is null, and its names are not checked", () => {
  const compatibility = {
    target: { emulator: null, arch: null, machine: null, virtType: null },
    maxVcpus: null,
    cpuModes: [{ name: "newer", supported: true, model: null }],
    firmware: ["newer"],
    secureBoot: null,
    features: [],
    options: { "newer.path": ["newer"], "disk.bus": [] },
    checks: [],
  };
  assert.deepEqual(
    machineCompatibilitySchema.parse(compatibility),
    compatibility,
  );
  const health = {
    running: false,
    disks: [
      {
        target: "vda",
        device: "newer",
        capacityBytes: null,
        allocationBytes: null,
        physicalBytes: null,
        error: "none",
      },
    ],
    memory: null,
    messages: [],
    pendingChanges: 0,
  };
  assert.deepEqual(machineHealthSchema.parse(health), health);
});

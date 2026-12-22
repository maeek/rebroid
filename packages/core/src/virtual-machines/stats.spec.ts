import assert from "node:assert/strict";
import { test } from "node:test";
import { pulseLimits } from "./limits";
import { pulsesRequestSchema } from "./stats";
import { accepted } from "./testing/bodies";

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

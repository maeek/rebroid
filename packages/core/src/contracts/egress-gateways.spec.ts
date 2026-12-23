import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  attachEgressGatewaySchema,
  createEgressGatewaySchema,
  egressGatewayAttachPlanSchema,
  egressGatewayAttachResultSchema,
  egressGatewayListSchema,
  egressGatewaySchema,
  rebuildEgressGatewaySchema,
  updateEgressGatewaySchema,
} from "./egress-gateways";

const gateway = {
  id: "gateway-1",
  name: "Sweden VPN",
  sourceType: "container",
  containerName: "gluetun",
  containerId: null,
  composeService: null,
  composeNetworks: [{ name: "network0", external: true }],
  keepAttached: false,
  state: "setup-required",
  stateReason: "Attach the VPN container.",
  problem: "route-conflict",
  egressNetworkName: "rebroid-egress-abc",
  gatewayIp: null,
  lastExitIp: null,
  lastExitCountry: null,
  lastTestedAt: null,
  deviceCount: 0,
  createdAt: "2026-12-13T10:00:00.000Z",
  updatedAt: "2026-12-13T10:00:00.000Z",
};

const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

test("a gateway's name is trimmed before its length is checked", () => {
  const containerName = "gluetun";
  assert.deepEqual(
    createEgressGatewaySchema.parse({ name: "  Sweden VPN ", containerName }),
    { name: "Sweden VPN", containerName },
  );
  assert.deepEqual(
    updateEgressGatewaySchema.parse({ name: ` ${"x".repeat(64)} ` }),
    { name: "x".repeat(64) },
  );
  refuses(createEgressGatewaySchema, [
    { name: "  ", containerName },
    { name: "x".repeat(65), containerName },
    { name: "VPN" },
    { name: "VPN", containerName, extra: true },
  ]);
});

test("a gateway runs in a container with a Docker name", () => {
  for (const containerName of ["/gluetun", "../etc", " gluetun", ""]) {
    refuses(createEgressGatewaySchema, [{ name: "VPN", containerName }]);
    refuses(updateEgressGatewaySchema, [{ containerName }]);
  }
});

test("an optional setting is a boolean or absent, never null", () => {
  for (const [schema, field] of [
    [updateEgressGatewaySchema, "keepAttached"],
    [attachEgressGatewaySchema, "keepAttached"],
    [attachEgressGatewaySchema, "restart"],
    [rebuildEgressGatewaySchema, "allowRestart"],
  ] as const) {
    assert.deepEqual(schema.parse({}), {});
    assert.deepEqual(schema.parse({ [field]: false }), { [field]: false });
    refuses(schema, [{ [field]: null }, { [field]: "yes" }]);
  }
  refuses(updateEgressGatewaySchema, [{ name: null }, { containerName: null }]);
});

test("an answer lists gateways that wait for their container", () => {
  const list = {
    availability: { available: false, reason: "No firewall agent." },
    gateways: [gateway],
  };
  assert.deepEqual(egressGatewayListSchema.parse(list), list);
  refuses(egressGatewaySchema, [
    { ...gateway, state: "unknown" },
    { ...gateway, composeNetworks: [{ name: "network0" }] },
    { ...gateway, containerId: undefined },
  ]);
});

test("an attach is planned and answered with the containers beside it", () => {
  const plan = {
    containerName: "gluetun",
    containerFound: true,
    containerRunning: true,
    attached: false,
    routeConflict: true,
    dependents: [{ id: "tx", name: "transmission", running: true }],
    egressNetworkName: "rebroid-egress-abc",
    networkProblem: null,
  };
  assert.deepEqual(egressGatewayAttachPlanSchema.parse(plan), plan);
  refuses(egressGatewayAttachPlanSchema, [{ ...plan, dependents: [{}] }]);

  const result = {
    gateway,
    method: "restart",
    restarted: ["transmission"],
    notRestarted: [{ name: "sonarr", reason: "It is paused." }],
  };
  assert.deepEqual(egressGatewayAttachResultSchema.parse(result), result);
  refuses(egressGatewayAttachResultSchema, [{ ...result, method: "guess" }]);
});

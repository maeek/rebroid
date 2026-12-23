import assert from "node:assert/strict";
import { test } from "node:test";
import {
  egressRouteSchema,
  engineUnavailableSchema,
  networkPolicyResultSchema,
} from "./shared-answers";

test("a route drops unknown fields and refuses an unknown state", () => {
  const route = {
    gatewayId: "gateway-nl",
    gatewayName: "Netherlands VPN",
    state: "connected",
  };
  assert.deepEqual(egressRouteSchema.parse({ ...route, more: 1 }), route);
  assert.ok(!egressRouteSchema.safeParse({ ...route, state: "lost" }).success);
});

test("a policy result has a hint or null", () => {
  const result = {
    status: "error",
    code: "agent_unavailable",
    message: "The firewall agent did not answer.",
    hint: null,
  };
  assert.deepEqual(networkPolicyResultSchema.parse(result), result);
  assert.ok(
    networkPolicyResultSchema.safeParse({ ...result, hint: "Start it." })
      .success,
  );
  const { hint: _, ...without } = result;
  assert.ok(!networkPolicyResultSchema.safeParse(without).success);
});

test("an unread engine is unsupported or unavailable", () => {
  for (const reason of ["feature_unsupported", "container_engine_unavailable"])
    assert.ok(engineUnavailableSchema.safeParse(reason).success, reason);
  assert.ok(!engineUnavailableSchema.safeParse("busy").success);
});

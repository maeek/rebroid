import { test } from "vitest";
import assert from "node:assert/strict";
import type { z } from "zod";
import { deliverWebhookSchema, maxWebhookBodyBytes } from "./workflow-webhooks";

const refusesEach = (schema: z.ZodType, bodies: Record<string, unknown>) => {
  for (const [what, body] of Object.entries(bodies))
    assert.equal(schema.safeParse(body).success, false, what);
};

test("a delivery is at most 64 KiB and has a well-formed capability", () => {
  const delivery = { capability: "a".repeat(43), raw: "" };
  assert.ok(
    deliverWebhookSchema.parse({
      ...delivery,
      raw: "x".repeat(maxWebhookBodyBytes),
    }),
  );
  refusesEach(deliverWebhookSchema, {
    "a short capability": { ...delivery, capability: "a".repeat(42) },
    "a capability with other characters": {
      ...delivery,
      capability: `${"a".repeat(42)}+`,
    },
    "a missing body": { capability: delivery.capability },
    "a body over 64 KiB": {
      ...delivery,
      raw: "x".repeat(maxWebhookBodyBytes + 1),
    },
    "a multi-byte body over 64 KiB": { ...delivery, raw: "é".repeat(32_769) },
    "an unknown method": { ...delivery, method: "TRACE" },
    "a lower-case method": { ...delivery, method: "post" },
    "an idempotency key with spaces": {
      ...delivery,
      idempotencyKey: "has space",
    },
    "an empty idempotency key": { ...delivery, idempotencyKey: "" },
    "a long idempotency key": {
      ...delivery,
      idempotencyKey: "k".repeat(129),
    },
    "unknown fields": { ...delivery, headers: {} },
  });
});

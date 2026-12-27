import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  createWebhookListenerSchema,
  createWebhookSchema,
  deliverWebhookSchema,
  enableWebhookSchema,
  maxWebhookBodyBytes,
  updateWebhookListenerSchema,
  updateWebhookSettingsSchema,
} from "./workflow-webhooks";

const refusesEach = (schema: z.ZodType, bodies: Record<string, unknown>) => {
  for (const [what, body] of Object.entries(bodies))
    assert.equal(schema.safeParse(body).success, false, what);
};

const virtualMachine = {
  kind: "virtual-machine",
  hostId: "local",
  uuid: "3f0c1f0e-5a8e-4f43-9d55-0d4ab1f0e001",
};

test("trims the name of a new webhook and refuses bad settings", () => {
  const settings = { allowedMethods: ["POST", "PUT"], expiresAt: null };
  assert.deepEqual(
    createWebhookSchema.parse({ name: "  Deploy hook ", ...settings }),
    { name: "Deploy hook", ...settings },
  );
  refusesEach(createWebhookSchema, {
    "an empty name": { name: "   " },
    "a long name": { name: "x".repeat(121) },
    "unknown fields": { name: "Hook", secret: "x" },
    "duplicate methods": { name: "Hook", allowedMethods: ["GET", "GET"] },
    "a body that is not an object": "Hook",
  });
  refusesEach(updateWebhookSettingsSchema, { "no change": {} });
  refusesEach(enableWebhookSchema, {
    "text for a boolean": { enabled: "true" },
  });
});

const listener = {
  workflowRevision: 2,
  workflowId: "workflow-1",
  mappings: { marker: "/body/marker" },
};
const onDevice = {
  ...listener,
  targetDeviceId: "device-1",
  startPolicy: "require-running",
};

test("a listener names one machine, with a start policy for a device alone", () => {
  assert.equal(
    createWebhookListenerSchema.parse({ ...onDevice, profileName: " work " })
      .profileName,
    "work",
  );
  const onMachine = { ...listener, target: virtualMachine };
  assert.deepEqual(createWebhookListenerSchema.parse(onMachine), onMachine);
  refusesEach(createWebhookListenerSchema, {
    "no machine": listener,
    "two machines": { ...onDevice, target: virtualMachine },
    "a device without a start policy": {
      ...onDevice,
      startPolicy: undefined,
    },
    "a virtual machine that it would start": {
      ...onMachine,
      startPolicy: "start-if-needed",
    },
    "a virtual machine with a profile": {
      ...onMachine,
      profileMode: "temporary",
    },
    "a negative workflow revision": { ...onDevice, workflowRevision: -1 },
    "a mapping that is not a pointer": { ...onDevice, mappings: { a: "x" } },
    "a mapping to a reserved key": {
      ...onDevice,
      mappings: { constructor: "/a" },
    },
    "an unknown start policy": { ...onDevice, startPolicy: "always" },
    "unknown fields": { ...onDevice, extra: true },
  });
});

test("a change to a listener keeps its machine unless it names one", () => {
  const change = {
    workflowRevision: 3,
    revision: 1,
    secretChanges: { token: null },
  };
  assert.deepEqual(updateWebhookListenerSchema.parse(change), change);
  refusesEach(updateWebhookListenerSchema, {
    "a revision that is not positive": { ...change, revision: 0 },
    "a start policy without a machine": {
      ...change,
      startPolicy: "require-running",
    },
  });
});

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

import assert from "node:assert/strict";
import { test } from "node:test";
import { runAdHocAiSchema } from "./automation-ai";
import { automationRunSchema, runAutomationSchema } from "./automation-runs";
import { automationDefinitionSchema } from "./automations";

const at = "2026-01-01T00:00:00.000Z";

test("reads a run with step results of an earlier release", () => {
  const run = automationRunSchema.parse({
    id: "run",
    automationId: "workflow",
    automationTriggerId: null,
    ownerUserId: "alice",
    targetDeviceId: "device",
    targetKind: "managed",
    targetProfileMode: null,
    targetProfileName: null,
    trigger: "manual",
    draft: true,
    status: "success",
    startedAt: at,
    completedAt: at,
    createdAt: at,
    updatedAt: at,
    error: null,
    stepResults: [
      {
        stepId: "wake",
        uses: "android.key",
        status: "success",
        startedAt: at,
        completedAt: at,
      },
    ],
  });
  assert.equal(run.draft, true);
  assert.equal(run.stepResults[0].output, null);
  assert.equal(run.stepResults[0].error, null);
});

test("refuses input values that are not text, too many or under a reserved key", () => {
  const accepts = (inputs: object) =>
    runAutomationSchema.safeParse({ ownerUserId: "alice", inputs }).success;
  assert.equal(accepts({ user: "bob" }), true);
  assert.equal(accepts({ user: 1 }), false);
  assert.equal(accepts({ constructor: "bob" }), false);
  assert.equal(
    accepts(
      Object.fromEntries(
        Array.from({ length: 33 }, (_, index) => [`key${index}`, "value"]),
      ),
    ),
    false,
  );
});

test("checks the earlier messages of an AI chat", () => {
  const accepts = (message: object) =>
    runAdHocAiSchema.safeParse({
      ownerUserId: "alice",
      targetDeviceId: "device",
      prompt: "Open settings.",
      conversation: [message],
    }).success;
  assert.equal(accepts({ role: "user", content: "Hello" }), true);
  assert.equal(accepts({ role: "system", content: "Hello" }), false);
  assert.equal(accepts({ role: "user", content: "a".repeat(12_001) }), false);
});

test("keeps the fields of a definition that the outline does not name", () => {
  const definition = {
    apiVersion: "rebroid.io/automation/v3",
    kind: "Workflow",
    metadata: { name: "Setup", later: 1 },
    spec: { steps: [{ id: "a", uses: "flow.wait", with: {} }], later: 1 },
  };
  assert.deepEqual(automationDefinitionSchema.parse(definition), definition);
});

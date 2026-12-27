import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  createAutomationTriggerSchema,
  updateAutomationTriggerSchema,
} from "./automation-triggers";

const schedule = {
  ownerUserId: "alice",
  name: "Daily setup",
  automationId: "workflow",
  targetDeviceId: "device",
  triggerType: "schedule",
  triggerConfig: { cronExpression: "0 9 * * *" },
};

const refusedFields = (result: z.ZodSafeParseResult<unknown>) =>
  result.error?.issues.map(({ path }) => path.join("."));

test("takes a schedule and leaves out nothing it was sent", () => {
  assert.deepEqual(createAutomationTriggerSchema.parse(schedule), schedule);
});

for (const triggerType of ["webhook", "event"]) {
  test(`refuses the unsupported ${triggerType} trigger on create and update`, () => {
    assert.deepEqual(
      refusedFields(
        createAutomationTriggerSchema.safeParse({ ...schedule, triggerType }),
      ),
      ["triggerType"],
    );
    assert.deepEqual(
      refusedFields(updateAutomationTriggerSchema.safeParse({ triggerType })),
      ["triggerType"],
    );
  });
}

test("changes a part of the settings, and refuses one it does not know", () => {
  const change = { triggerConfig: { startPolicy: "require-running" } };
  assert.deepEqual(updateAutomationTriggerSchema.parse(change), change);
  assert.deepEqual(
    refusedFields(
      updateAutomationTriggerSchema.safeParse({
        triggerConfig: { timeZone: "UTC" },
      }),
    ),
    ["triggerConfig"],
  );
});

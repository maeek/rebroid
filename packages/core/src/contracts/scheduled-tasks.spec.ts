import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  createScheduledTaskSchema,
  schedulePreviewQuerySchema,
  schedulePreviewSchema,
  scheduledTaskActionSchema,
  scheduledTaskSchema,
  updateScheduledTaskSchema,
} from "./scheduled-tasks";

const machine = {
  hostId: "local",
  uuid: "a0000000-0000-4000-8000-000000000001",
};
const task = {
  id: "task-1",
  name: "Nightly cleanup",
  enabled: true,
  kind: "custom",
  predefinedKey: null,
  cronExpression: "0 3 * * *",
  actionType: "prune_images",
  payload: { danglingOnly: true },
  lastRunAt: null,
  nextRunAt: "2026-12-14T03:00:00.000Z",
  lastStatus: "never_run",
  lastError: null,
  createdAt: "2026-12-13T10:00:00.000Z",
  updatedAt: "2026-12-13T10:00:00.000Z",
};
const created = {
  name: "Nightly cleanup",
  cronExpression: "0 3 * * *",
  actionType: "prune_images",
};

const refuses = (schema: z.ZodType, values: unknown[]) => {
  for (const value of values)
    assert.ok(!schema.safeParse(value).success, JSON.stringify(value));
};

test("an action is listed with a type nobody knows and its own label", () => {
  const action = {
    type: "start_virtual_machine",
    label: "Start a machine",
    description: "Starts it.",
    capability: "feature.virtual-machines",
  };
  assert.deepEqual(scheduledTaskActionSchema.parse(action), action);
  refuses(
    scheduledTaskActionSchema,
    ["", "x".repeat(81), 3].map((type) => ({ ...action, type })),
  );
  refuses(
    scheduledTaskActionSchema,
    ["", "feature.unknown"].map((capability) => ({ ...action, capability })),
  );
});

test("an action of Rebroid itself names no feature", () => {
  const action = {
    type: "check_rebroid_release",
    label: "Check for a new Rebroid release",
    description: "Asks GitHub.",
  };
  assert.deepEqual(scheduledTaskActionSchema.parse(action), action);
});

test("a task is created with an action type nobody knows", () => {
  const input = { ...created, actionType: "polish_the_disks" };
  assert.deepEqual(createScheduledTaskSchema.parse(input), input);
  refuses(createScheduledTaskSchema, [
    { ...created, actionType: "" },
    { ...created, actionType: "x".repeat(81) },
  ]);
});

test("a name and a cron expression have limits", () => {
  refuses(createScheduledTaskSchema, [
    { ...created, name: "a" },
    { ...created, name: "a".repeat(121) },
    { ...created, cronExpression: "* *" },
    { ...created, cronExpression: "*".repeat(121) },
    { ...created, extra: true },
  ]);
  refuses(schedulePreviewQuerySchema, [
    {},
    { cronExpression: "* *" },
    { cronExpression: "0 3 * * *", extra: "1" },
  ]);
});

test("only the payload of a change may be null", () => {
  assert.deepEqual(updateScheduledTaskSchema.parse({}), {});
  assert.deepEqual(updateScheduledTaskSchema.parse({ payload: null }), {
    payload: null,
  });
  refuses(updateScheduledTaskSchema, [
    { name: null },
    { enabled: null },
    { cronExpression: null },
    { actionType: null },
  ]);
});

test("a payload takes the settings that actions read", () => {
  for (const payload of [
    {},
    { danglingOnly: false },
    { retentionDays: 1 },
    { retentionDays: 3650 },
    machine,
  ])
    assert.deepEqual(updateScheduledTaskSchema.parse({ payload }), { payload });

  for (const payload of [
    { retentionDays: 0 },
    { retentionDays: 3651 },
    { retentionDays: 1.5 },
    { retentionDays: "14" },
    { retentionDays: null },
    { danglingOnly: "false" },
    { ...machine, hostId: "" },
    { ...machine, hostId: "x".repeat(201) },
    { ...machine, uuid: "not-a-uuid" },
    { keepLast: 3 },
    [],
  ]) {
    refuses(createScheduledTaskSchema, [{ ...created, payload }]);
    refuses(updateScheduledTaskSchema, [{ payload }]);
  }
});

test("a task answers its payload as it was stored", () => {
  assert.deepEqual(scheduledTaskSchema.parse(task), task);
  for (const payload of [null, {}, machine, { retentionDays: 9000, old: "x" }])
    assert.deepEqual(scheduledTaskSchema.parse({ ...task, payload }), {
      ...task,
      payload,
    });
  refuses(scheduledTaskSchema, [
    { ...task, kind: "imported" },
    { ...task, lastStatus: "running" },
    { ...task, payload: "none" },
  ]);
});

test("a stored setting of another type does not fail the task", () => {
  const { payload } = scheduledTaskSchema.parse({
    ...task,
    payload: { danglingOnly: "yes", retentionDays: null, uuid: 3 },
  });
  assert.equal(payload?.danglingOnly, undefined);
  assert.equal(payload?.retentionDays, undefined);
  assert.equal(payload?.uuid, undefined);
});

test("a preview answers the next run in the zone of the schedules", () => {
  const preview = {
    timeZone: "Europe/Warsaw",
    nextRunAt: "2026-12-14T02:00:00.000Z",
  };
  assert.deepEqual(schedulePreviewSchema.parse(preview), preview);
  refuses(schedulePreviewSchema, [{ timeZone: "Europe/Warsaw" }]);
});

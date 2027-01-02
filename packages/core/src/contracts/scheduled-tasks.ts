import { z } from "zod";
import { featureFlagKeys } from "../capabilities/index";
import {
  cronExpressionField,
  displayNameField,
  isoDateTimeField,
} from "./fields";
import { named, request } from "./schema";

/** The requests and answers of maintenance tasks. */

/** Owning modules register their own actions, so any bounded text is a type. */
const actionTypeField = z
  .string()
  .min(1)
  .max(80)
  .meta({ example: "prune_images" });

/**
 * The servers whose Docker a maintenance task works on: those that are
 * connected when it runs, or the ones with these ids.
 */
export const dockerTaskHostsSchema = z.union([
  z.literal("all"),
  z
    .array(z.union([z.literal("local"), z.uuid()]))
    .min(1)
    .max(500),
]);
export type DockerTaskHosts = z.output<typeof dockerTaskHostsSchema>;

const payloadNotes = {
  hosts: {
    description:
      "Only for the Docker actions: `all` for every server whose Docker Rebroid manages and that is connected when the task runs, or the ids of the servers, where `local` is Rebroid's own. Without it, a task works where the `defaultHosts` of its action say.",
    example: ["local"],
  },
  danglingOnly: {
    description:
      "Decides nothing any more: the clean-up settings of Docker say which images go.",
    example: true,
  },
  retentionDays: {
    description:
      "Retention period in days for runtime logs and build or workflow history.",
    example: 30,
  },
  hostId: {
    description:
      "Only for the virtual machine power actions: the id of the machine host.",
    example: "local",
  },
  uuid: {
    description:
      "Only for the virtual machine power actions: the libvirt UUID of the machine.",
    example: "a0000000-0000-4000-8000-000000000001",
  },
};

// Answers

/**
 * A stored payload can be older than its action. Fields nobody knows are kept
 * and a value of another type is left out, so that one task does not fail the list.
 */
const storedPayloadSchema = z
  .looseObject({
    danglingOnly: z
      .boolean()
      .optional()
      .catch(undefined)
      .meta(payloadNotes.danglingOnly),
    retentionDays: z
      .number()
      .optional()
      .catch(undefined)
      .meta(payloadNotes.retentionDays),
    hostId: z.string().optional().catch(undefined).meta(payloadNotes.hostId),
    uuid: z.string().optional().catch(undefined).meta(payloadNotes.uuid),
    hosts: z
      .union([z.literal("all"), z.array(z.string())])
      .optional()
      .catch(undefined)
      .meta(payloadNotes.hosts),
  })
  .meta({ id: "ScheduledTaskPayloadDto" });

export const scheduledTaskSchema = named("ScheduledTaskDto", {
  id: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  kind: z.enum(["predefined", "custom"]),
  predefinedKey: z.string().nullable(),
  cronExpression: z.string(),
  actionType: actionTypeField,
  payload: storedPayloadSchema.nullable(),
  lastRunAt: isoDateTimeField.nullable(),
  nextRunAt: isoDateTimeField.nullable(),
  lastStatus: z.enum(["never_run", "success", "failed"]),
  lastError: z.string().nullable(),
  createdAt: isoDateTimeField,
  updatedAt: isoDateTimeField,
});
export type ScheduledTask = z.output<typeof scheduledTaskSchema>;

/**
 * Where an action works: on Rebroid's own machine only, on the servers that its
 * payload names of those whose Docker Rebroid manages, or on the host of the virtual machine in its payload.
 */
export const scheduledTaskPlaces = ["own", "docker-hosts", "machine"] as const;
export type ScheduledTaskPlace = (typeof scheduledTaskPlaces)[number];

/** Where a Docker task works that names no servers. */
export const dockerTaskDefaultHosts = ["own", "all"] as const;
export type DockerTaskDefaultHosts = (typeof dockerTaskDefaultHosts)[number];

export const scheduledTaskActionSchema = named("ScheduledTaskActionDto", {
  type: actionTypeField,
  label: z.string(),
  description: z.string(),
  capability: z.enum(featureFlagKeys).optional().meta({
    description:
      "The feature that the action belongs to, left out for one of Rebroid itself. It can be off while its tasks still clean up.",
    example: "feature.docker",
  }),
  runsOn: z.enum(scheduledTaskPlaces).meta({
    description:
      "Where it works: on Rebroid's own machine only, on the servers whose Docker Rebroid manages and that `hosts` in the payload names, or on the host of the virtual machine in its payload.",
    example: "own",
  }),
  defaultHosts: z.enum(dockerTaskDefaultHosts).optional().meta({
    description:
      "Only for an action that runs on `docker-hosts`: where a task without `hosts` works, on Rebroid's own server or on every one that is connected.",
    example: "own",
  }),
});
export type ScheduledTaskAction = z.output<typeof scheduledTaskActionSchema>;

export const schedulePreviewSchema = named("SchedulePreviewDto", {
  timeZone: z.string().meta({ example: "Europe/Warsaw" }),
  nextRunAt: isoDateTimeField,
});
export type SchedulePreview = z.output<typeof schedulePreviewSchema>;

// Requests

export const schedulePreviewQuerySchema = z.strictObject({
  cronExpression: cronExpressionField.meta({ example: "0 3 * * *" }),
});
export type SchedulePreviewQuery = z.output<typeof schedulePreviewQuerySchema>;

/** The settings of every action. Which of them an action needs is up to the action. */
export const scheduledTaskPayloadSchema = request(
  "ScheduledTaskPayloadInputDto",
  {
    danglingOnly: z.boolean().optional().meta(payloadNotes.danglingOnly),
    retentionDays: z
      .int()
      .min(1)
      .max(3650)
      .optional()
      .meta(payloadNotes.retentionDays),
    hostId: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .meta(payloadNotes.hostId),
    uuid: z.guid().optional().meta(payloadNotes.uuid),
    hosts: dockerTaskHostsSchema.optional().meta(payloadNotes.hosts),
  },
);

export const createScheduledTaskSchema = request("CreateScheduledTaskDto", {
  name: displayNameField.meta({ example: "Weekly Docker cleanup" }),
  enabled: z.boolean().optional().meta({
    description: "A new task without it is enabled.",
    example: true,
  }),
  cronExpression: cronExpressionField.meta({ example: "0 3 * * 0" }),
  actionType: actionTypeField,
  payload: scheduledTaskPayloadSchema.nullable().optional(),
});
export type CreateScheduledTask = z.output<typeof createScheduledTaskSchema>;

export const updateScheduledTaskSchema = request(
  "UpdateScheduledTaskDto",
  createScheduledTaskSchema.partial().shape,
);
export type UpdateScheduledTask = z.output<typeof updateScheduledTaskSchema>;

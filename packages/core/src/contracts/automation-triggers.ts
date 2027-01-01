import { z } from "zod";
import { workflowTargetSchema } from "../automation/targets";
import { profileTargetFields, startPolicyField } from "./automation-runs";
import {
  automationGridFilterFields,
  automationIdField,
  automationLastStatuses,
  automationOwnerIdField,
  automationsGridFacetsSchema,
  automationsGridQuerySchema,
  automationTagSchema,
  automationTagsInputField,
  changedByAssistantField,
  inputRevisionField,
  workflowInputValuesField,
  workflowSecretChangesField,
} from "./automations";
import {
  cronExpressionField,
  displayNameField,
  isoDateTimeField,
} from "./fields";
import { named, request } from "./schema";

/** The requests and answers of the schedules that start a stored workflow. */

const triggerTypeField = z.enum(["schedule"]);

// Answers

export const automationTriggerSchema = named("AutomationTriggerDto", {
  configuredSecrets: z.array(z.string()).optional(),
  inputRevision: z.int().optional(),
  id: z.string(),
  ownerUserId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  automationId: z.string(),
  targetDeviceId: z.string().optional().meta({
    description:
      "The id of a device, the UUID of a virtual machine, or the name of a container. Missing when the workflow runs without a machine.",
  }),
  target: workflowTargetSchema.optional(),
  profileMode: z.string().nullable(),
  profileName: z.string().nullable(),
  enabled: z.boolean(),
  tags: z.array(automationTagSchema),
  triggerType: triggerTypeField,
  triggerConfig: z.record(z.string(), z.unknown()),
  lastRunAt: isoDateTimeField.nullable(),
  lastRunId: z.string().nullable(),
  lastSkippedAt: isoDateTimeField.optional().meta({
    description:
      "When the last tick started no run. Only there while no run is newer.",
  }),
  nextRunAt: isoDateTimeField.nullable(),
  lastStatus: z.enum(automationLastStatuses),
  lastError: z.string().nullable(),
  createdAt: isoDateTimeField,
  updatedAt: isoDateTimeField,
  changedByAssistant: changedByAssistantField,
});
export type AutomationTrigger = z.output<typeof automationTriggerSchema>;

export const automationTriggersGridPageSchema = named(
  "AutomationTriggersGridPageDto",
  {
    items: z.array(automationTriggerSchema),
    total: z.number(),
    page: z.number(),
    pageSize: z.number(),
    facets: automationsGridFacetsSchema,
  },
);
export type AutomationTriggersGridPage = z.output<
  typeof automationTriggersGridPageSchema
>;

// Requests

export const automationTriggersGridQuerySchema = z.strictObject({
  ...automationsGridQuerySchema.shape,
  q: automationGridFilterFields.q.meta({ example: "daily smoke" }),
  enabled: z.enum(["true", "false"]).optional(),
});
export type AutomationTriggersGridQuery = z.output<
  typeof automationTriggersGridQuerySchema
>;

const scheduleConfigSchema = request("AutomationScheduleTriggerConfigDto", {
  inputs: workflowInputValuesField.optional(),
  cronExpression: cronExpressionField.meta({ example: "0 9 * * *" }),
  startPolicy: startPolicyField.optional().meta({
    description:
      "For devices only. A new schedule starts the device if needed.",
  }),
});

export const createAutomationTriggerSchema = request(
  "CreateAutomationTriggerDto",
  {
    ownerUserId: automationOwnerIdField,
    ...profileTargetFields,
    secretChanges: workflowSecretChangesField.optional(),
    inputRevision: inputRevisionField.optional(),
    name: displayNameField.meta({ example: "Daily setup" }),
    description: z.string().max(2000).nullable().optional(),
    automationId: automationIdField,
    targetDeviceId: automationIdField
      .optional()
      .meta({ description: "The device to run on." }),
    target: workflowTargetSchema.optional().meta({
      description:
        "The machine to run on, instead of targetDeviceId. Leave both out for a workflow that runs without a machine. The profile fields and startPolicy are for devices only.",
    }),
    enabled: z
      .boolean()
      .optional()
      .meta({ description: "A new schedule without it is enabled." }),
    tags: automationTagsInputField.optional(),
    triggerType: triggerTypeField,
    triggerConfig: scheduleConfigSchema,
  },
);
export type CreateAutomationTrigger = z.output<
  typeof createAutomationTriggerSchema
>;

export const updateAutomationTriggerSchema = request(
  "UpdateAutomationTriggerDto",
  {
    ...createAutomationTriggerSchema.partial().shape,
    triggerConfig: request(
      "UpdateAutomationScheduleTriggerConfigDto",
      scheduleConfigSchema.partial().shape,
    )
      .optional()
      .meta({
        description: "Omitted schedule settings retain their current values.",
      }),
  },
);
export type UpdateAutomationTrigger = z.output<
  typeof updateAutomationTriggerSchema
>;

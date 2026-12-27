import { z } from "zod";
import { workflowTargetSchema } from "../automation/targets";
import { webhookMethods } from "../automation/webhook";
import { startPolicyField } from "./automation-runs";
import {
  inputRevisionField,
  workflowInputKeyField,
  workflowInputValuesField,
  workflowSecretChangesField,
} from "./automations";
import { isoDateTimeField } from "./fields";
import { named, request } from "./schema";

/** The requests and answers of the webhooks that start stored workflows. */

/** The largest body that a sender may post, in bytes. */
export const maxWebhookBodyBytes = 65_536;

const identifier = z.string().min(1).max(200);
const profileModeField = z.enum(["persistent", "temporary"]);
const uuidField = z.string().meta({ format: "uuid" });
const nameField = z.string().trim().min(1).max(120);
const allowedMethodsField = z
  .array(z.enum(webhookMethods))
  .min(1)
  .max(webhookMethods.length)
  .refine((methods) => new Set(methods).size === methods.length);
const expiryField = z.iso.datetime({ offset: true }).nullable();

/** Where each workflow input is in the posted JSON, as a JSON pointer. */
const mappingsField = z
  .record(
    workflowInputKeyField,
    z
      .string()
      .max(512)
      .regex(/^(?:\/(?:[^~/]|~[01])*)*$/),
  )
  .refine((mappings) => Object.keys(mappings).length <= 32);

// Answers

export const webhookListenerSchema = named("WebhookListenerDto", {
  id: uuidField,
  revision: z.number(),
  workflowId: z.string(),
  target: workflowTargetSchema,
  targetDeviceId: z.string().meta({
    description:
      "The id of a device, or the UUID of a virtual machine, which only `target` tells apart from the same one on another host.",
  }),
  profileMode: profileModeField.optional(),
  profileName: z.string().optional(),
  startPolicy: startPolicyField,
  values: z.record(z.string(), z.string()).optional(),
  mappings: z.record(z.string(), z.string()),
  configuredSecrets: z.array(z.string()),
  needsReview: z.boolean().optional(),
});
export type WebhookListener = z.output<typeof webhookListenerSchema>;

const endpointFields = {
  id: uuidField,
  name: z.string(),
  enabled: z.boolean(),
  expiresAt: isoDateTimeField.nullable(),
  affectedWorkflows: z.array(z.string()).optional(),
};

export const webhookEndpointSchema = named("WebhookEndpointDto", {
  ...endpointFields,
  allowedMethods: z.array(z.enum(webhookMethods)),
  listeners: z.array(webhookListenerSchema),
});
export type WebhookEndpoint = z.output<typeof webhookEndpointSchema>;

export const webhookEndpointSummarySchema = named("WebhookEndpointSummaryDto", {
  ...endpointFields,
  listenerCount: z.number(),
  lastTriggeredAt: isoDateTimeField.nullable(),
});
export type WebhookEndpointSummary = z.output<
  typeof webhookEndpointSummarySchema
>;

export const webhookCapabilitySchema = named("WebhookCapabilityDto", {
  capability: z.string().min(1),
});

export const issuedWebhookSchema = named("IssuedWebhookDto", {
  endpoint: webhookEndpointSchema,
  capability: z.string().min(1),
});

export const removedWebhookSchema = named("RemovedWebhookDto", {
  id: uuidField,
});

export const webhookOutcomeStatuses = [
  "queued",
  "target_busy",
  "invalid_inputs",
  "workflow_changed",
  "unavailable",
] as const;

export const webhookOutcomeSchema = named("WebhookOutcomeDto", {
  listenerId: z.string(),
  workflowId: z.string(),
  targetDeviceId: z.string().optional(),
  target: workflowTargetSchema
    .optional()
    .meta({ description: "Set for a machine that is not a device." }),
  reason: z.string().optional().meta({
    description: "Why the machine was unavailable, as a schedule keeps it.",
  }),
  runId: z.string().optional(),
  status: z.enum(webhookOutcomeStatuses),
});
export type WebhookOutcome = z.output<typeof webhookOutcomeSchema>;

const deliveryFields = {
  id: uuidField,
  createdAt: isoDateTimeField,
  outcomes: z.array(webhookOutcomeSchema),
};
export const webhookDeliverySchema = named(
  "WebhookDeliveryDto",
  deliveryFields,
);
export type WebhookDelivery = z.output<typeof webhookDeliverySchema>;

export const workflowWebhookDeliverySchema = named(
  "WorkflowWebhookDeliveryDto",
  { ...deliveryFields, endpointId: z.string(), endpointName: z.string() },
);

export const webhookDeliveryReceiptSchema = named("WebhookDeliveryReceiptDto", {
  deliveryId: uuidField,
});

export const webhookKeyUnavailableSchema = named("WebhookKeyUnavailableDto", {
  statusCode: z.literal(503),
  code: z.literal("webhook_key_unavailable"),
  message: z.string(),
});

export const webhookMethodNotAllowedSchema = named(
  "WebhookMethodNotAllowedDto",
  {
    statusCode: z.literal(405),
    code: z.literal("webhook_method_not_allowed"),
    allowedMethods: z.array(z.enum(webhookMethods)),
  },
);

// Requests

export const renameWebhookSchema = request("RenameWebhookDto", {
  name: nameField,
});
export type RenameWebhook = z.output<typeof renameWebhookSchema>;

const settingsFields = {
  allowedMethods: allowedMethodsField.optional(),
  expiresAt: expiryField.optional(),
};

export const createWebhookSchema = request("CreateWebhookDto", {
  name: nameField,
  ...settingsFields,
});
export type CreateWebhook = z.output<typeof createWebhookSchema>;

export const updateWebhookSettingsSchema = z
  .strictObject(settingsFields)
  .refine((settings) => Object.keys(settings).length > 0)
  .meta({ id: "UpdateWebhookSettingsDto" });
export type UpdateWebhookSettings = z.output<
  typeof updateWebhookSettingsSchema
>;

export const enableWebhookSchema = request("EnableWebhookDto", {
  enabled: z.boolean(),
});
export type EnableWebhook = z.output<typeof enableWebhookSchema>;

/** A machine as a request names it, in `target` or as a device by its id, with what a run may choose for a device. */
const machineFields = {
  target: workflowTargetSchema.optional(),
  targetDeviceId: identifier.optional(),
  profileMode: profileModeField.optional(),
  profileName: z.string().trim().min(1).max(64).optional(),
  startPolicy: startPolicyField.optional(),
};
export type WebhookMachine = z.output<z.ZodObject<typeof machineFields>>;

const isOneMachine = ({
  target,
  targetDeviceId,
  profileMode,
  profileName,
  startPolicy,
}: WebhookMachine) => {
  if (Boolean(target) === Boolean(targetDeviceId)) return false;
  if (!target || target.kind === "device") return startPolicy !== undefined;
  return !profileMode && !profileName && startPolicy !== "start-if-needed";
};
const namesNoMachine = (value: WebhookMachine) =>
  Object.keys(machineFields).every(
    (key) => value[key as keyof WebhookMachine] === undefined,
  );

const inputFields = {
  workflowRevision: inputRevisionField,
  values: workflowInputValuesField.optional(),
  secretChanges: workflowSecretChangesField.optional(),
};

/** A device needs a start policy. Another machine takes no profile and is never started. */
export const createWebhookListenerSchema = z
  .strictObject({
    workflowId: identifier,
    ...machineFields,
    ...inputFields,
    mappings: mappingsField,
  })
  .refine(isOneMachine)
  .meta({ id: "CreateWebhookListenerDto" });
export type CreateWebhookListener = z.output<
  typeof createWebhookListenerSchema
>;

/** Without a machine the saved one stays. A machine replaces everything the listener keeps about the old one. */
export const updateWebhookListenerSchema = z
  .strictObject({
    revision: z.int().positive(),
    ...machineFields,
    ...inputFields,
    mappings: mappingsField.optional(),
  })
  .refine((value) => namesNoMachine(value) || isOneMachine(value))
  .meta({ id: "UpdateWebhookListenerDto" });
export type UpdateWebhookListener = z.output<
  typeof updateWebhookListenerSchema
>;

/** What web passes on of a request to a webhook's own address. */
export const deliverWebhookSchema = request("DeliverWebhookDto", {
  capability: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  method: z.enum([...webhookMethods, "HEAD", "OPTIONS"]).optional(),
  raw: z
    .string()
    .refine(
      (value) => new TextEncoder().encode(value).length <= maxWebhookBodyBytes,
    )
    .meta({ description: "The posted body, of at most 64 KiB." }),
  idempotencyKey: z
    .string()
    .regex(/^[\x21-\x7e]{1,128}$/)
    .optional(),
});
export type DeliverWebhook = z.output<typeof deliverWebhookSchema>;

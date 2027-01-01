import { z } from "zod";
import {
  alertDeliveryProblems,
  alertDestinationTypes,
  alertKinds,
  alertLimits,
  alertReasons,
  alertRuleDefinitions,
  alertTopicPattern,
  isAlertUrl,
  telegramChatPattern,
  telegramTokenPattern,
} from "./alert-values";
import { displayNameField, isoDateTimeField } from "./fields";
import { named, openEnum, request } from "./schema";

/** What Rebroid watches on its hosts, what it found, and where it sends word of it. */

export const alertKindSchema = z.enum(alertKinds);

// Alerts

export const alertSchema = named("AlertDto", {
  id: z.string(),
  kind: openEnum(alertKinds),
  hostId: z.string().meta({
    description: "`local` is the host Rebroid runs on.",
  }),
  hostName: z.string().nullable().meta({
    description:
      "As it was called when the alert began. Null for the host Rebroid runs on.",
  }),
  target: z.string().nullable().meta({
    description:
      "The device of a disk or the name of a container. Null when it is about the host itself.",
  }),
  targetId: z.string().nullable().meta({
    description: "The id that the container had when the alert began.",
  }),
  reason: openEnum(alertReasons).nullable().meta({
    description: "How a container failed.",
  }),
  value: z.number().nullable().meta({
    description:
      "What was measured when the alert began, in percent or °C, or the exit code of a container that stopped.",
  }),
  limit: z.number().nullable(),
  minutes: z.number().int().nullable().meta({
    description: "How long it had lasted when the alert began.",
  }),
  startedAt: isoDateTimeField,
  endedAt: isoDateTimeField.nullable(),
});
export type Alert = z.output<typeof alertSchema>;

export const alertsSchema = named("AlertsDto", {
  open: z.array(alertSchema).meta({ description: "Newest first." }),
  ended: z.array(alertSchema).meta({
    description: `The ${alertLimits.history} that ended last, the newest first.`,
  }),
});
export type Alerts = z.output<typeof alertsSchema>;

export const openAlertsSchema = named("OpenAlertsDto", {
  open: z.array(alertSchema).meta({ description: "Newest first." }),
});
export type OpenAlerts = z.output<typeof openAlertsSchema>;

// Rules

export const alertRuleSchema = named("AlertRuleDto", {
  kind: openEnum(alertKinds),
  enabled: z.boolean(),
  limit: z.number().nullable().meta({
    description:
      "In percent, or °C for the temperature. Null when the kind has none.",
  }),
  minutes: z.number().int().nullable().meta({
    description:
      "How long it has to last before it is an alert. Null when the kind has none.",
  }),
});
export type AlertRule = z.output<typeof alertRuleSchema>;

export const alertRulesSchema = named("AlertRulesDto", {
  rules: z.array(alertRuleSchema),
});
export type AlertRules = z.output<typeof alertRulesSchema>;

const ruleShape = {
  kind: alertKindSchema,
  enabled: z.boolean(),
  limit: z.int().nullable(),
  minutes: z.int().nullable(),
};

/** Every number that a kind has must be there and in its bounds, and no other. */
const fitsItsKind = (rule: z.output<z.ZodObject<typeof ruleShape>>) =>
  (["limit", "minutes"] as const).every((name) => {
    const bounds = alertRuleDefinitions[rule.kind][name];
    const value = rule[name];
    if (!bounds) return value === null;
    return value !== null && value >= bounds.min && value <= bounds.max;
  });

export const saveAlertRulesSchema = request("SaveAlertRulesDto", {
  rules: z
    .array(
      request("SaveAlertRuleDto", ruleShape).refine(fitsItsKind, {
        error: "A number is missing, out of bounds or does not apply.",
      }),
    )
    .min(1)
    .max(alertKinds.length)
    .refine(
      (rules) => new Set(rules.map(({ kind }) => kind)).size === rules.length,
      { error: "Each kind can be there once." },
    )
    .meta({ description: "The rules to change. The others stay." }),
});
export type SaveAlertRules = z.output<typeof saveAlertRulesSchema>;

// Destinations

const url = z.string().trim().max(alertLimits.url).refine(isAlertUrl, {
  error: "Enter an http or https address without a sign-in in it.",
});
const secureUrl = url.refine((value) => value.startsWith("https://"), {
  error: "Enter an https address.",
});
const token = z.string().trim().max(alertLimits.token);

const targetSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("ntfy"),
    server: url,
    topic: z.string().trim().regex(alertTopicPattern),
    token: token.default("").meta({
      description: "The access token of a protected topic.",
    }),
  }),
  z.strictObject({ type: z.literal("discord"), url: secureUrl }),
  z.strictObject({ type: z.literal("slack"), url: secureUrl }),
  z.strictObject({
    type: z.literal("telegram"),
    botToken: z.string().trim().regex(telegramTokenPattern),
    chatId: z.string().trim().regex(telegramChatPattern),
  }),
  z.strictObject({
    type: z.literal("webhook"),
    url,
    authorization: token
      .regex(/^[\x20-\x7e]*$/)
      .default("")
      .meta({ description: "Sent as the `Authorization` header." }),
  }),
]);
export type AlertTarget = z.output<typeof targetSchema>;

export const saveAlertDestinationSchema = request("SaveAlertDestinationDto", {
  name: displayNameField.meta({ example: "My phone" }),
  enabled: z.boolean().default(true),
  target: targetSchema.optional().meta({
    description:
      "Where messages go. It is never answered. Leave it out of a change to keep the saved one.",
  }),
  openToAll: z.boolean().optional().meta({
    description:
      "Whether the workflows of every account may send messages here, not only those of administrators. Left out of a change it stays, and a new destination is closed.",
  }),
});
export type SaveAlertDestination = z.output<typeof saveAlertDestinationSchema>;

const deliveryProblemSchema = named("AlertDeliveryProblemDto", {
  code: openEnum(alertDeliveryProblems).meta({
    description:
      "`unreachable` when nothing answered, `refused` when the answer was no success, `locked` when the saved address cannot be opened.",
  }),
  status: z.number().int().nullable().meta({
    description: "The HTTP status of a refusal.",
  }),
});

export const alertDestinationSchema = named("AlertDestinationDto", {
  id: z.string(),
  name: z.string(),
  type: openEnum(alertDestinationTypes),
  enabled: z.boolean(),
  openToAll: z.boolean().meta({
    description: "Whether workflows of every account may send messages here.",
  }),
  server: z.string().meta({
    description:
      "The host name that messages go to. The rest of the address is a secret and stays here.",
  }),
  lastSentAt: isoDateTimeField.nullable(),
  problem: deliveryProblemSchema.nullable().meta({
    description: "Why the last message did not arrive. Null when it did.",
  }),
  createdAt: isoDateTimeField,
});
export type AlertDestination = z.output<typeof alertDestinationSchema>;

export const alertDestinationsSchema = named("AlertDestinationsDto", {
  destinations: z.array(alertDestinationSchema),
});
export type AlertDestinations = z.output<typeof alertDestinationsSchema>;

// Messages

/** What a workflow or an API token sends to a destination. */
export const sendAlertMessageSchema = request("SendAlertMessageDto", {
  title: z.string().trim().max(alertLimits.messageTitle).optional().meta({
    description: "The first line.",
  }),
  text: z.string().trim().min(1).max(alertLimits.message).meta({
    description: "Plain text. What a destination cannot take is cut off.",
  }),
});
export type SendAlertMessage = z.output<typeof sendAlertMessageSchema>;

export const requestAlertMessageSchema = request("RequestAlertMessageDto", {
  ...sendAlertMessageSchema.shape,
  administrator: z.boolean().meta({
    description:
      "Whether the account that sends it is an administrator. Others reach only destinations that are open to all.",
  }),
});
export type RequestAlertMessage = z.output<typeof requestAlertMessageSchema>;

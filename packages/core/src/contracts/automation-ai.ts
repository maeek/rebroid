import { z } from "zod";
import {
  AUTOMATION_AI_CONVERSATION_MAX_MESSAGES,
  AUTOMATION_AI_MESSAGE_MAX_LENGTH,
  AUTOMATION_AI_RUN_MAX_TIMEOUT_MS,
} from "../automation/ai-run";
import {
  attachmentIdField,
  profileTargetFields,
  startPolicyField,
} from "./automation-runs";
import {
  aiModelSelectionFields,
  automationIdField,
  automationOwnerIdField,
} from "./automations";
import { named, request } from "./schema";

/** The requests and answers of prompts that the device agent runs without a stored workflow. */

const aiTargetFields = {
  ownerUserId: automationOwnerIdField,
  targetDeviceId: automationIdField.meta({
    example: "98a530d6-a45d-466a-9cb4-c023067c4971",
  }),
  attachmentId: attachmentIdField.optional(),
  ...profileTargetFields,
};

const conversationField = z
  .array(
    request("RunAdHocAiConversationMessageDto", {
      role: z.enum(["user", "assistant"]),
      content: z
        .string()
        .min(1)
        .max(AUTOMATION_AI_MESSAGE_MAX_LENGTH)
        .meta({ example: "Open settings." }),
    }),
  )
  .max(AUTOMATION_AI_CONVERSATION_MAX_MESSAGES);

const toolNamesField = z.array(z.string().max(120)).max(500);

export const runAdHocAiSchema = request("RunAdHocAiAutomationDto", {
  ...aiTargetFields,
  ...aiModelSelectionFields,
  startPolicy: startPolicyField
    .optional()
    .meta({ description: "Left out, the device must be running." }),
  prompt: z
    .string()
    .min(1)
    .max(AUTOMATION_AI_MESSAGE_MAX_LENGTH)
    .meta({ example: "Open settings and verify Wi-Fi is visible." }),
  conversation: conversationField.optional(),
  clientMessageId: z
    .string()
    .max(120)
    .optional()
    .meta({ example: "msg_01HV4Y6N2R2N4SVJ8VJ7HJZJAA" }),
  capabilities: toolNamesField.optional(),
  agentMode: z
    .enum(["adaptive", "controller", "planned"])
    .optional()
    .meta({ description: "Defaults to adaptive." }),
  rawShellPolicy: z
    .enum(["deny", "allowlisted"])
    .optional()
    .meta({ description: "Defaults to deny." }),
  maxActions: z
    .int()
    .min(1)
    .max(100)
    .optional()
    .meta({ description: "Defaults to 20." }),
  timeoutMs: z
    .int()
    .min(1000)
    .max(AUTOMATION_AI_RUN_MAX_TIMEOUT_MS)
    .optional()
    .meta({ description: "Defaults to 120000." }),
});
export type RunAdHocAi = z.output<typeof runAdHocAiSchema>;

export const suggestAdHocAiPromptsSchema = request("SuggestAdHocAiPromptsDto", {
  ...aiTargetFields,
  providerId: aiModelSelectionFields.providerId,
  modelId: aiModelSelectionFields.modelId,
  appName: z.string().min(1).max(200).meta({ example: "Android 14" }),
  currentPrompt: z
    .string()
    .max(AUTOMATION_AI_MESSAGE_MAX_LENGTH)
    .optional()
    .meta({ example: "Turn on dark mode" }),
  conversation: conversationField.optional(),
  recentEvents: z
    .array(
      request("AiPromptSuggestionContextEventDto", {
        type: z.string().max(120).meta({ example: "ai.plan.proposed" }),
        message: z
          .string()
          .max(2000)
          .meta({ example: "Current screen: Home screen." }),
      }),
    )
    .max(100)
    .optional(),
  allowedTools: toolNamesField.optional(),
});
export type SuggestAdHocAiPrompts = z.output<
  typeof suggestAdHocAiPromptsSchema
>;

const aiPromptSuggestionSchema = named("AiPromptSuggestionDto", {
  id: z.string().meta({ example: "open-settings" }),
  label: z.string().meta({ example: "Open settings" }),
  prompt: z.string().meta({
    example: "Open Android Settings and inspect display options.",
  }),
});
export type AiPromptSuggestion = z.output<typeof aiPromptSuggestionSchema>;

export const aiPromptSuggestionsSchema = named("AiPromptSuggestionsDto", {
  suggestions: z.array(aiPromptSuggestionSchema),
});
export type AiPromptSuggestions = z.output<typeof aiPromptSuggestionsSchema>;

export const clearedAdHocAiRunsSchema = named("ClearedAdHocAiRunsDto", {
  cleared: z.number(),
});
export type ClearedAdHocAiRuns = z.output<typeof clearedAdHocAiRunsSchema>;

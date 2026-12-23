import { z } from "zod";
import { openAiBillingCodes } from "../automation/ai-provider-billing";
import { isoDateTimeField } from "./fields";
import { answerSide, named, request, requestSide, type Side } from "./schema";

export const aiProviderKinds = [
  "openai",
  "openai-compatible",
  "ollama",
] as const;
export const aiProviderProtocols = [
  "openai-chat-completions",
  "ollama-native-chat",
] as const;
export const aiProviderServerFlavors = [
  "auto",
  "openai",
  "llama-cpp",
  "lemonade",
  "ollama",
] as const;
export const aiThinkingModes = [
  "disabled",
  "bounded",
  "provider-default",
] as const;
const aiModelRoles = ["controller", "planner", "vision"] as const;

const aiProviderKind = z.enum(aiProviderKinds);
const aiProviderProtocol = z.enum(aiProviderProtocols);
const aiProviderServerFlavor = z.enum(aiProviderServerFlavors);
export const aiModelRoleSchema = z.enum(aiModelRoles);

const optionalNumber = z.number().nullish();

const modelSettings = ({ object, text }: Side) =>
  object("AutomationAiProviderModelSettingsDto", {
    systemPrompt: text(8_000).nullish(),
    temperature: optionalNumber,
    topP: optionalNumber,
    topK: optionalNumber,
    numCtx: optionalNumber,
    repeatPenalty: optionalNumber,
    seed: optionalNumber,
    keepAlive: text(80).nullish(),
    thinkingMode: z.enum(aiThinkingModes).nullish(),
    reasoningBudgetTokens: optionalNumber,
  });

const modelCapabilities = ({ object }: Side) =>
  object("AutomationAiProviderModelCapabilitiesDto", {
    streaming: z.boolean().optional(),
    structuredOutput: z.boolean().optional(),
    tools: z.boolean().optional(),
    vision: z.boolean().optional(),
    reasoning: z.boolean().optional(),
  });

const answeredCapabilities = modelCapabilities(answerSide);

const modelIdField = (side: Side) =>
  side.text(120, 1).meta({ example: "qwen2.5vl:7b" });

const labelField = (side: Side, example: string) =>
  side.text(160, 1).meta({ example });

const providerFields = (side: Side) => ({
  id: side.text(80, 1).meta({ example: "local-ollama" }),
  label: labelField(side, "Local Ollama"),
  kind: aiProviderKind,
  baseUrl: side.text(500, 1).meta({ example: "http://localhost:11434" }),
  apiKey: side.text(2_000).nullish().meta({
    description:
      "Masked on reads. Send a new value to replace the stored secret, or null to clear it.",
  }),
  enabled: z.boolean(),
});

// ---------- answers ----------

export const aiProviderModelSchema = named("AutomationAiProviderModelDto", {
  id: modelIdField(answerSide),
  label: labelField(answerSide, "Qwen 2.5 VL 7B"),
  roles: z.array(aiModelRoleSchema),
  settings: modelSettings(answerSide),
  capabilities: answeredCapabilities.optional(),
  enabled: z.boolean(),
  defaultFor: z.array(aiModelRoleSchema),
});
export type AiProviderModel = z.output<typeof aiProviderModelSchema>;

const openAiBillingIssueSchema = named("OpenAiBillingIssueDto", {
  code: z.enum(openAiBillingCodes),
  observedAt: isoDateTimeField,
});
export type OpenAiBillingIssue = z.output<typeof openAiBillingIssueSchema>;

export const aiProviderSchema = named("AutomationAiProviderResponseDto", {
  ...providerFields(answerSide),
  protocol: aiProviderProtocol,
  serverFlavor: aiProviderServerFlavor,
  models: z.array(aiProviderModelSchema),
  billingIssue: openAiBillingIssueSchema.optional(),
});
export type AiProvider = z.output<typeof aiProviderSchema>;

/** An enabled provider with its enabled models, for those who may use AI but not see its connection. */
export const aiModelCatalogProviderSchema = named(
  "AutomationAiModelCatalogProviderDto",
  {
    id: z.string(),
    label: z.string(),
    kind: aiProviderKind,
    protocol: aiProviderProtocol.optional(),
    serverFlavor: aiProviderServerFlavor.optional(),
    models: z.array(aiProviderModelSchema),
  },
);
export type AiModelCatalogProvider = z.output<
  typeof aiModelCatalogProviderSchema
>;

export const aiProviderHealthSchema = named("AutomationAiProviderHealthDto", {
  providerId: z.string(),
  modelId: z.string().optional(),
  status: z.enum(["ok", "error", "disabled"]),
  message: z.string(),
  checkedAt: isoDateTimeField,
  serverFlavor: aiProviderServerFlavor.optional(),
});
export type AiProviderHealth = z.output<typeof aiProviderHealthSchema>;

export const aiProviderRemoteModelSchema = named(
  "AutomationAiProviderRemoteModelDto",
  {
    id: z.string(),
    label: z.string(),
    family: z.string().optional(),
    parameterSize: z.string().optional(),
    quantizationLevel: z.string().optional(),
    capabilities: answeredCapabilities.optional(),
  },
);
export type AiProviderRemoteModel = z.output<
  typeof aiProviderRemoteModelSchema
>;

export const aiProviderModelDownloadSchema = named(
  "AutomationAiProviderModelDownloadDto",
  {
    id: z.string(),
    providerId: z.string(),
    modelId: z.string(),
    label: z.string().optional(),
    status: z.enum(["queued", "running", "completed", "failed"]),
    message: z.string(),
    total: z.number().nullable(),
    completed: z.number().nullable(),
    percent: z.number().nullable(),
    createdAt: isoDateTimeField,
    updatedAt: isoDateTimeField,
    finishedAt: isoDateTimeField.nullable(),
  },
);
export type AiProviderModelDownload = z.output<
  typeof aiProviderModelDownloadSchema
>;

// ---------- requests ----------

const requestedRoles = z.array(aiModelRoleSchema).max(aiModelRoles.length);

export const createAiProviderModelSchema = request(
  "CreateAutomationAiProviderModelDto",
  {
    id: modelIdField(requestSide),
    label: labelField(requestSide, "Qwen 2.5 VL 7B"),
    roles: requestedRoles.optional().meta({
      description: "A new model without it gets controller and planner.",
    }),
    settings: modelSettings(requestSide),
    capabilities: modelCapabilities(requestSide).optional(),
    enabled: z.boolean(),
    defaultFor: requestedRoles.optional().meta({
      description:
        "The roles that the model is the provider's default for. A new model without it gets none.",
    }),
  },
);
export type CreateAiProviderModel = z.output<
  typeof createAiProviderModelSchema
>;

export const updateAiProviderModelSchema = request(
  "UpdateAutomationAiProviderModelDto",
  createAiProviderModelSchema.partial().shape,
);
export type UpdateAiProviderModel = z.output<
  typeof updateAiProviderModelSchema
>;

export const createAiProviderSchema = request("CreateAutomationAiProviderDto", {
  ...providerFields(requestSide),
  protocol: aiProviderProtocol.optional().meta({
    description: "A new provider without it gets openai-chat-completions.",
  }),
  serverFlavor: aiProviderServerFlavor.optional().meta({
    description:
      "A new provider without it gets openai for the kind openai, and else auto.",
  }),
  models: requestSide.list(createAiProviderModelSchema, 500),
});
export type CreateAiProvider = z.output<typeof createAiProviderSchema>;

/** An omitted or masked API key stays the same. */
export const updateAiProviderSchema = request(
  "UpdateAutomationAiProviderDto",
  createAiProviderSchema.partial().shape,
);
export type UpdateAiProvider = z.output<typeof updateAiProviderSchema>;

/** A provider whose connection is checked before it is saved. */
export const checkAiProviderCandidateSchema = request(
  "AutomationAiProviderCandidateHealthDto",
  createAiProviderSchema.shape,
);

export const aiProviderHealthQuerySchema = z.strictObject({
  modelId: z.string().max(120).optional(),
  role: aiModelRoleSchema.optional(),
});
export type AiProviderHealthQuery = z.output<
  typeof aiProviderHealthQuerySchema
>;

export const downloadAiProviderModelSchema = request(
  "DownloadAutomationAiProviderModelDto",
  {
    modelId: requestSide.text(120, 1).meta({ example: "qwen3.5:latest" }),
    label: requestSide.text(160).optional().meta({
      example: "Qwen 3.5 Latest",
    }),
  },
);
export type DownloadAiProviderModel = z.output<
  typeof downloadAiProviderModelSchema
>;

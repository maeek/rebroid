import assert from "node:assert/strict";
import { test } from "node:test";
import type { z } from "zod";
import {
  aiProviderHealthQuerySchema,
  aiProviderSchema,
  checkAiProviderCandidateSchema,
  createAiProviderModelSchema,
  createAiProviderSchema,
  downloadAiProviderModelSchema,
  updateAiProviderModelSchema,
  updateAiProviderSchema,
} from "./ai-providers";

const model = {
  id: "qwen2.5vl:7b",
  label: "Qwen 2.5 VL 7B",
  settings: {},
  enabled: true,
};
const provider = {
  id: "local-ollama",
  label: "Local Ollama",
  kind: "ollama",
  baseUrl: "http://localhost:11434",
  models: [model],
  enabled: true,
};
const billingIssue = {
  code: "insufficient_quota",
  observedAt: "2026-01-04T00:00:00.000Z",
};

const accepts = (schema: z.ZodType, value: unknown) =>
  schema.safeParse(value).success;

test("a new provider and its models do without the fields that have defaults", () => {
  for (const schema of [createAiProviderSchema, checkAiProviderCandidateSchema])
    assert.deepEqual(schema.parse(provider), provider);
  assert.deepEqual(createAiProviderModelSchema.parse(model), model);
});

test("the fields of a new provider keep their limits", () => {
  for (const [field, longest] of [
    ["id", 80],
    ["label", 160],
    ["baseUrl", 500],
  ] as const) {
    const withField = (value: unknown) =>
      accepts(createAiProviderSchema, { ...provider, [field]: value });
    assert.ok(withField("x".repeat(longest)), field);
    for (const value of ["", "x".repeat(longest + 1), null, undefined])
      assert.ok(!withField(value), `${field} ${String(value).length}`);
  }
  for (const [field, value] of [
    ["kind", "anthropic"],
    ["protocol", "grpc"],
    ["serverFlavor", null],
  ] as const)
    assert.ok(
      !accepts(createAiProviderSchema, { ...provider, [field]: value }),
      field,
    );
});

test("an API key has up to 2,000 characters or is null", () => {
  const withKey = (apiKey: unknown) =>
    accepts(createAiProviderSchema, { ...provider, apiKey });
  assert.ok(withKey(null));
  assert.ok(withKey("x".repeat(2_000)));
  assert.ok(!withKey("x".repeat(2_001)));
});

test("a provider has up to 500 models", () => {
  const withModels = (count: number) =>
    accepts(createAiProviderSchema, {
      ...provider,
      models: Array.from({ length: count }, (_, index) => ({
        ...model,
        id: `model-${index}`,
      })),
    });
  assert.ok(withModels(500));
  assert.ok(!withModels(501));
});

test("a model has up to 3 known roles", () => {
  const roles = ["controller", "planner", "vision"];
  for (const field of ["roles", "defaultFor"]) {
    const withRoles = (value: unknown) =>
      accepts(createAiProviderModelSchema, { ...model, [field]: value });
    assert.ok(withRoles([]));
    assert.ok(withRoles(roles));
    assert.ok(!withRoles([...roles, "vision"]));
    assert.ok(!withRoles(["writer"]));
    assert.ok(!withRoles(null));
  }
});

test("a model's id, label and settings keep their limits", () => {
  const accepted = (change: object) =>
    accepts(createAiProviderModelSchema, { ...model, ...change });
  assert.ok(accepted({ id: "x".repeat(120), label: "x".repeat(160) }));
  assert.ok(!accepted({ id: "x".repeat(121) }));
  assert.ok(!accepted({ label: "x".repeat(161) }));
  assert.ok(
    accepted({
      settings: { temperature: null, thinkingMode: "bounded", keepAlive: "5m" },
      capabilities: { tools: true },
    }),
  );
  for (const change of [
    { settings: undefined },
    { settings: { systemPrompt: "x".repeat(8_001) } },
    { settings: { temperature: "0.5" } },
    { settings: { more: 1 } },
    { capabilities: { tools: "yes" } },
    { more: 1 },
  ])
    assert.ok(!accepted(change), Object.keys(change).join());
});

test("an update takes one field and adds none", () => {
  assert.deepEqual(updateAiProviderSchema.parse({ enabled: false }), {
    enabled: false,
  });
  assert.deepEqual(updateAiProviderModelSchema.parse({ label: "Qwen" }), {
    label: "Qwen",
  });
  assert.ok(!accepts(updateAiProviderSchema, { label: null }));
  assert.ok(!accepts(updateAiProviderModelSchema, { enabled: null }));
});

test("a request may not carry a billing issue", () => {
  for (const [schema, value] of [
    [createAiProviderSchema, provider],
    [checkAiProviderCandidateSchema, provider],
    [updateAiProviderSchema, { enabled: true }],
  ] as const)
    assert.ok(!accepts(schema, { ...value, billingIssue }));
});

test("an answered provider has its roles, protocol and billing issue", () => {
  const answer = {
    ...provider,
    protocol: "openai-chat-completions",
    serverFlavor: "auto",
    apiKey: "********",
    models: [{ ...model, roles: ["planner"], defaultFor: [] }],
    billingIssue,
  };
  assert.deepEqual(aiProviderSchema.parse(answer), answer);
  assert.ok(!accepts(aiProviderSchema, { ...answer, models: [model] }));
  assert.ok(!accepts(aiProviderSchema, { ...answer, serverFlavor: "vllm" }));
});

test("a download and a health check name their model", () => {
  assert.ok(accepts(downloadAiProviderModelSchema, { modelId: "qwen3.5" }));
  assert.ok(!accepts(downloadAiProviderModelSchema, { label: "Qwen" }));
  assert.ok(!accepts(downloadAiProviderModelSchema, { modelId: " " }));
  assert.ok(accepts(aiProviderHealthQuerySchema, {}));
  assert.ok(
    accepts(aiProviderHealthQuerySchema, { modelId: "qwen", role: "vision" }),
  );
  assert.ok(!accepts(aiProviderHealthQuerySchema, { role: "writer" }));
});

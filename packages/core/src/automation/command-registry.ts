import type {
  AutomationCommandOutputMetadata,
  AutomationFieldRef,
  AutomationStepOutputRef,
} from "./definition";

export type { AutomationCommandOutputMetadata } from "./definition";

export interface AutomationCommandEditorMetadata {
  inputDefaults: Record<string, unknown>;
  inputFieldOrder: string[];
  yamlSnippetFields: string[];
}

export type AutomationCommandEditorMetadataOverride =
  Partial<AutomationCommandEditorMetadata>;

export const summaryOutput: AutomationCommandOutputMetadata = {
  key: "summary",
  label: "Summary",
  type: "string",
  description: "Human-readable step result summary.",
};

export type AutomationCommandOutcome =
  "succeeded" | "not_found" | "unsupported" | "failed" | "uncertain";

const commandOutcomeOutput: AutomationCommandOutputMetadata = {
  key: "commandOutcome",
  label: "Command outcome",
  type: "string",
  description: "succeeded, not_found, unsupported, failed, or uncertain.",
};

export const normalizeCommandOutputs = (
  outputs: AutomationCommandOutputMetadata[] = [],
) => {
  const seen = new Set<string>();
  return [summaryOutput, commandOutcomeOutput, ...outputs].filter((output) => {
    if (seen.has(output.key)) {
      return false;
    }
    seen.add(output.key);
    return true;
  });
};

/**
 * Runs a program in a container. It takes no value from outside the workflow:
 * arguments can be read in the container's process list.
 */
export const containerCommandUses = "container.exec";

export const actionInputBindingType = (
  uses: string,
  key: string,
  property: unknown,
): "string" | "number" | "boolean" | undefined => {
  if (!isRecord(property)) return undefined;
  if (uses === "ai.run" && key !== "prompt") return undefined;
  if (uses === "android.adbShell" && key === "command") return undefined;
  if (uses === containerCommandUses) return undefined;
  const type = nullableValueType(property) ?? property.type;
  if (type === "integer") return "number";
  if (type === "number" || type === "boolean" || type === "string") {
    return type;
  }
  return undefined;
};

/** The value type of a JSON schema `anyOf: [<type>, { type: "null" }]`. */
const nullableValueType = (property: Record<string, unknown>) => {
  const variants = property.anyOf;
  if (!Array.isArray(variants) || variants.length !== 2) return undefined;
  const values = variants.filter(
    (variant) => !isRecord(variant) || variant.type !== "null",
  );
  if (values.length !== 1 || !isRecord(values[0])) return undefined;
  return values[0].type;
};

export const acceptsWorkflowInput = (
  uses: string,
  field: string,
  type: "text" | "secret",
) => {
  if (
    uses === "ai.run" ||
    uses === "android.adbShell" ||
    uses === containerCommandUses
  )
    return false;
  if (uses === "android.viewerCommand" && field === "command") return false;
  if (type === "text") return true;
  return (
    field === "text" &&
    (uses === "android.assertTextExists" ||
      uses === "android.assertTextMissing")
  );
};

const hasReference = (value: unknown): value is Record<"$ref", unknown> =>
  isRecord(value) && Object.hasOwn(value, "$ref");

const hasText = (value: unknown): value is Record<"$text", unknown> =>
  isRecord(value) && Object.hasOwn(value, "$text");

/** Whether the field gets its value only when the step runs. */
export const hasActionInputBinding = (value: unknown) =>
  hasReference(value) || hasText(value);

export const actionInputBinding = (
  value: unknown,
): AutomationStepOutputRef | undefined => {
  if (!hasReference(value) || !isRecord(value.$ref)) return undefined;
  if (Object.keys(value).length !== 1 || Object.keys(value.$ref).length !== 3)
    return undefined;
  const { source, stepId, outputKey } = value.$ref;
  if (
    source !== "stepOutput" ||
    typeof stepId !== "string" ||
    typeof outputKey !== "string"
  )
    return undefined;
  if (!stepId.trim() || !outputKey.trim()) return undefined;
  return { source, stepId: stepId.trim(), outputKey: outputKey.trim() };
};

/** What a field takes from an earlier step or from the run, such as its machine. */
export const fieldReference = (
  value: unknown,
): AutomationFieldRef | undefined => {
  const output = actionInputBinding(value);
  if (output) return output;
  if (!hasReference(value) || !isRecord(value.$ref)) return undefined;
  if (Object.keys(value).length !== 1 || Object.keys(value.$ref).length !== 2)
    return undefined;
  const { source, key } = value.$ref;
  return source === "runContext" && typeof key === "string" && key.trim()
    ? { source, key: key.trim() }
    : undefined;
};

/** The text of a field that takes values into it, such as `nightly-{run.date}`. Null when it is not one text. */
export const fieldText = (value: unknown): string | null | undefined => {
  if (!hasText(value)) return undefined;
  return Object.keys(value).length === 1 && typeof value.$text === "string"
    ? value.$text
    : null;
};

export const buildCommandEditorMetadata = (
  inputSchema: Record<string, unknown>,
  override?: AutomationCommandEditorMetadataOverride,
): AutomationCommandEditorMetadata => {
  const properties = propertiesOf(inputSchema);
  const derivedFieldOrder = Object.keys(properties);
  const inputDefaults = {
    ...defaultsOf(properties),
    ...(override?.inputDefaults ?? {}),
  };
  const inputFieldOrder = override?.inputFieldOrder ?? derivedFieldOrder;
  const requiredFields = new Set(requiredPropertiesOf(inputSchema));
  const yamlSnippetFields =
    override?.yamlSnippetFields ??
    inputFieldOrder.filter(
      (fieldName: string) =>
        requiredFields.has(fieldName) ||
        Object.hasOwn(inputDefaults, fieldName),
    );

  return {
    inputDefaults,
    inputFieldOrder,
    yamlSnippetFields,
  };
};

const propertiesOf = (schema: Record<string, unknown>) => {
  if (!isRecord(schema.properties)) return {};
  return schema.properties as Record<string, Record<string, unknown>>;
};

const defaultsOf = (properties: Record<string, Record<string, unknown>>) =>
  Object.fromEntries(
    Object.entries(properties)
      .filter(([, propertySchema]) => Object.hasOwn(propertySchema, "default"))
      .map(([propertyName, propertySchema]) => [
        propertyName,
        propertySchema.default,
      ]),
  );

const requiredPropertiesOf = (schema: Record<string, unknown>) =>
  Array.isArray(schema.required)
    ? schema.required.filter(
        (field): field is string => typeof field === "string",
      )
    : [];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

import type { AutomationValueRef } from "./definition";
import { isWorkflowInputKey } from "./workflow-inputs";

/** A value inside a text, such as `{run.date}`. */
export interface Placeholder {
  /** As it is written, with its braces. */
  source: string;
  /** Null for what names no value, and for a brace that is not closed. */
  ref: Exclude<AutomationValueRef, { source: "literal" }> | null;
}

/** The values of a run that a text can show, with their run context keys. */
export const textRunValues: ReadonlyMap<string, string> = new Map([
  ["run.date", "run.date"],
  ["run.time", "run.time"],
  ["run.id", "runId"],
  ["target.name", "target.name"],
  ["run.failed", "run.failed"],
  ["run.outcome", "run.outcome"],
  ["run.error", "run.error"],
  ["run.leftBehind", "run.leftBehind"],
]);

const pattern = /\{\{|\{([^{}]*)\}|\{/g;

const refNamed = (name: string): Placeholder["ref"] => {
  const key = textRunValues.get(name);
  if (key) return { source: "runContext", key };
  const [group, first, ...rest] = name.split(".");
  if (group === "inputs")
    return rest.length === 0 && isWorkflowInputKey(first)
      ? { source: "input", key: first }
      : null;
  const outputKey = rest.join(".");
  if (group !== "steps" || !first || !outputKey) return null;
  return { source: "stepOutput", stepId: first, outputKey };
};

const placeholder = (source: string, name = ""): Placeholder => ({
  source,
  ref: refNamed(name),
});

/** The values that a text takes. `{{` writes a brace, and a step whose id has a dot cannot be named. */
export const textPlaceholders = (text: string): Placeholder[] =>
  Array.from(text.matchAll(pattern))
    .filter(([source]) => source !== "{{")
    .map(([source, name]) => placeholder(source, name));

const shown = (value: unknown) => {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
};

/** Puts the values into a text. One that is missing leaves nothing, so that a message about a failure is still sent. */
export const renderText = (
  text: string,
  read: (placeholder: Placeholder) => unknown,
): string =>
  text.replace(pattern, (source, name?: string) =>
    source === "{{" ? "{" : shown(read(placeholder(source, name))),
  );

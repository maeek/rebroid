import { z } from "zod";

/**
 * The AI assistants that something acts for or was changed by: their ids, separated by commas. What carries the mark
 * may do only what every one of them may.
 */
export const assistantMarkSchema = z
  .string()
  .max(8000)
  .regex(/^[\w-]{1,64}(,[\w-]{1,64})*$/);
export type AssistantMark = z.output<typeof assistantMarkSchema>;

/** Stands for an assistant from before each one had an id. Only the rules of the administrator apply to it. */
export const unknownAssistant = "unknown";

export const assistantIdsOf = (mark: AssistantMark) => mark.split(",");

/** One mark for several. Undefined when none of them is there. */
export const joinAssistantMarks = (
  ...marks: readonly (AssistantMark | null | undefined)[]
): AssistantMark | undefined => {
  const ids = marks.flatMap((mark) => (mark ? assistantIdsOf(mark) : []));
  return ids.length > 0 ? [...new Set(ids)].sort().join(",") : undefined;
};

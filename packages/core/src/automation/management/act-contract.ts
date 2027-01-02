import { z } from "zod";
import { assistantMarkSchema } from "../../access/assistant-mark";
import { workflowTargetSchema } from "../targets";
import { managedRefSchema } from "./ref";

/**
 * How the engine has web do a management step. Web answers with one JSON line at a time, so that a lost connection
 * shows at once: without a last line, the step may have been done.
 */

/** Who or what started the run, which decides what its steps may do. */
export const runOriginSchema = z.strictObject({
  trigger: z.enum(["manual", "api", "schedule", "webhook"]),
  apiTokenId: z.string().min(1).max(120).optional(),
  /** The AI assistants that wrote or started it, so their limits apply. */
  assistant: assistantMarkSchema.optional(),
});
export type RunOrigin = z.output<typeof runOriginSchema>;

export const actRequestSchema = z.strictObject({
  ownerUserId: z.string().min(1).max(200),
  origin: runOriginSchema,
  run: z.strictObject({
    id: z.string().min(1).max(120),
    workflowId: z.string().min(1).max(120),
    workflowName: z.string().max(200),
    stepId: z.string().min(1).max(120),
  }),
  /** The machine that the run holds. */
  heldTarget: workflowTargetSchema.optional(),
  uses: z.string().regex(/^rebroid(\.[A-Za-z][A-Za-z0-9]*){2,}$/),
  with: z.record(z.string(), z.unknown()),
});
export type ActRequest = z.output<typeof actRequestSchema>;

const outputs = z.record(z.string(), z.unknown());

export const actLineSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("working"),
    /** From 0 to 100. */
    progress: z.number().min(0).max(100).optional(),
    note: z.string().optional(),
  }),
  z.object({
    state: z.literal("done"),
    outputs,
    /** What the run page says about it. */
    text: z.string(),
    created: managedRefSchema.optional(),
  }),
  z.object({
    state: z.literal("failed"),
    /** Whether nothing happened. Otherwise it may have been done, and nothing repeats it. */
    certain: z.boolean(),
    message: z.string(),
    outputs: outputs.optional(),
  }),
]);
export type ActLine = z.output<typeof actLineSchema>;
export type ActDone = Extract<ActLine, { state: "done" }>;

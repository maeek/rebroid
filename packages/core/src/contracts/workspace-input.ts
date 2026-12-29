import { z } from "zod";
import { namedKeyCodes } from "../automation/key-combination";

/**
 * What a program does on the screen of a container workspace. The orchestrator
 * sends one of these at a time to the stream relay, which tells the workspace.
 */

/** The longest text of one request. The workspace types it key by key and answers when it is done. */
export const workspaceInputTextLength = 100;

/** A pixel of the workspace's screen. One beyond its edge means the edge. */
const pixel = z.int().min(0).max(65_535);
const point = { x: pixel, y: pixel };

const keyCode = z
  .string()
  .refine((code) => namedKeyCodes.includes(code), "Unknown key.");

export const workspaceInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("move"), ...point }),
  /** Holds the left button until a `release`, whatever comes between. */
  z.strictObject({ kind: z.literal("hold") }),
  z.strictObject({ kind: z.literal("release") }),
  z
    .strictObject({
      kind: z.literal("click"),
      ...point,
      button: z.enum(["left", "middle", "right"]),
      clicks: z.int().min(1).max(3),
    })
    .refine(
      ({ button, clicks }) => button === "left" || clicks === 1,
      "Only the left button takes several clicks at once.",
    ),
  z.strictObject({
    kind: z.literal("scroll"),
    ...point,
    direction: z.enum(["up", "down"]),
    notches: z.int().min(1).max(100),
  }),
  z.strictObject({
    kind: z.literal("type"),
    text: z.string().min(1).max(workspaceInputTextLength),
  }),
  /** Presses the key once while the modifiers are held. */
  z.strictObject({
    kind: z.literal("press"),
    modifiers: z.array(keyCode).max(8),
    key: z.union([
      z.strictObject({ code: keyCode }),
      z.strictObject({ character: z.string().regex(/^[!-~]$/) }),
    ]),
  }),
]);

export type WorkspaceInput = z.output<typeof workspaceInputSchema>;

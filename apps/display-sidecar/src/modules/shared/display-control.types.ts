import { z } from "zod";

const coordinate = z.number().min(-1_000_000).max(1_000_000);
const videoDimension = z.int().positive().max(16_384);
const scrollAxis = z.number().min(-16).max(16);

export const keyboardControlSchema = z.object({
  eventType: z.enum(["keydown", "keyup"]).optional(),
  key: z.string().max(256).optional(),
  code: z.string().max(128).optional(),
  repeat: z.boolean().optional(),
  altKey: z.boolean().optional(),
  ctrlKey: z.boolean().optional(),
  metaKey: z.boolean().optional(),
  shiftKey: z.boolean().optional(),
});
export type KeyboardControlPayload = z.output<typeof keyboardControlSchema>;

export function printableKeyboardText(event: KeyboardControlPayload) {
  const key = event.key ?? "";
  if (
    event.eventType === "keydown" &&
    Array.from(key).length === 1 &&
    !event.ctrlKey &&
    !event.metaKey &&
    (!event.altKey || !/^[a-z0-9]$/i.test(key))
  ) {
    return key;
  }
  return null;
}

export const touchControlSchema = z.object({
  action: z.enum(["tap", "swipe", "pointer"]).optional(),
  eventType: z.enum(["down", "move", "up", "cancel"]).optional(),
  pointerId: z.int().min(0).max(0x7fffffff).optional(),
  pointerType: z.literal("mouse").optional().meta({
    description:
      "A live mouse pointer. A move with no buttons pressed is a hover.",
  }),
  buttons: z.int().min(0).max(7).optional().meta({
    description:
      "Pressed buttons as an Android mask: 1 primary, 2 secondary, 4 tertiary.",
  }),
  actionButton: z.literal([1, 2, 4]).optional().meta({
    description:
      "The button a down or up event presses or releases, as the same mask.",
  }),
  x: coordinate.optional(),
  y: coordinate.optional(),
  x1: coordinate.optional(),
  y1: coordinate.optional(),
  x2: coordinate.optional(),
  y2: coordinate.optional(),
  videoWidth: videoDimension.optional(),
  videoHeight: videoDimension.optional(),
  durationMs: z.int().min(0).max(60_000).optional(),
});
export type TouchControlPayload = z.output<typeof touchControlSchema>;

export const scrollControlSchema = z.object({
  x: coordinate,
  y: coordinate,
  videoWidth: videoDimension,
  videoHeight: videoDimension,
  horizontal: scrollAxis,
  vertical: scrollAxis,
});
export type ScrollControlPayload = z.output<typeof scrollControlSchema>;

import { BadRequestException } from "@nestjs/common";
import { z } from "zod";
import {
  keyboardControlSchema,
  scrollControlSchema,
  touchControlSchema,
} from "../shared/display-control.types";
import type { DisplayControlRequest } from "./display.types";

const identity = { id: z.string().max(128).optional() };
const controlSchema = z.discriminatedUnion("type", [
  z.object({
    ...identity,
    type: z.literal("action"),
    command: z.string().min(1).max(128),
  }),
  keyboardControlSchema.extend({ ...identity, type: z.literal("keyboard") }),
  touchControlSchema
    .extend({ ...identity, type: z.literal("touch") })
    .refine(
      (touch) =>
        touch.pointerId === undefined ||
        (touch.action === "pointer" &&
          touch.eventType !== undefined &&
          touch.videoWidth !== undefined &&
          touch.videoHeight !== undefined &&
          touch.x !== undefined &&
          touch.x >= 0 &&
          touch.x < touch.videoWidth &&
          touch.y !== undefined &&
          touch.y >= 0 &&
          touch.y < touch.videoHeight),
    )
    .refine((touch) =>
      touch.pointerType === "mouse"
        ? touch.pointerId !== undefined
        : touch.buttons === undefined && touch.actionButton === undefined,
    ),
  scrollControlSchema.extend({ ...identity, type: z.literal("scroll") }),
  z.object({
    ...identity,
    type: z.literal("clipboard"),
    paste: z.boolean().optional(),
    text: z
      .string()
      .max(64 * 1024)
      .optional(),
  }),
  z.object({
    ...identity,
    type: z.literal("display-size"),
    // Null returns to the size of the device.
    area: z
      .object({
        width: z.number().positive().max(16_384),
        height: z.number().positive().max(16_384),
        pixelRatio: z.number().min(0.25).max(8),
      })
      .nullable(),
  }),
]);

export const validateDisplayControl = (
  input: unknown,
): DisplayControlRequest => {
  const parsed = controlSchema.safeParse(input);
  if (!parsed.success)
    throw new BadRequestException("Invalid viewer control message.");
  return parsed.data;
};

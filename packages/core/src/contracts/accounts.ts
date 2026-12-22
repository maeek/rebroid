import { z } from "zod";

/** The id web gives an account. */
export const accountIdSchema = z
  .string()
  .min(1)
  .max(200)
  // No spaces around it.
  .regex(/^\S(?:.*\S)?$/);

/** The accounts one request may name. */
export const accountIdsSchema = z.array(accountIdSchema).min(1).max(256);

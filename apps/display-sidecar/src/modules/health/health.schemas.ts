import { named } from "@rebroid/core/contracts/schema";
import { z } from "zod";

export const healthSchema = named("HealthDto", {
  ok: z.boolean(),
  service: z.string(),
  port: z.number(),
  auth: named("HealthAuthDto", { sharedSecretConfigured: z.boolean() }),
  externalAdb: named("ExternalAdbReadinessDto", {
    adb: z.boolean(),
    keyStorage: z.boolean(),
    usb: z.enum(["not_configured", "configured", "unavailable"]),
  }).optional(),
});

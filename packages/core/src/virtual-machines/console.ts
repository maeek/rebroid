import { z } from "zod";
import { accountIdsSchema } from "../contracts/accounts";
import { request } from "../contracts/schema";
import { keyboardLayouts } from "./limits";

export const updateConsoleSettingsSchema = request("UpdateConsoleSettingsDto", {
  keyboardLayout: z.enum(keyboardLayouts).meta({
    description: "The keyboard layout of the guest.",
  }),
});
export type UpdateConsoleSettings = z.output<
  typeof updateConsoleSettingsSchema
>;

export const createConsoleSessionSchema = request("CreateConsoleSessionDto", {
  capabilities: request("ConsoleCapabilitiesInputDto", {
    control: z.boolean().meta({
      description: "Send keyboard and pointer input.",
    }),
    clipboard: z.boolean().meta({
      description: "Share the clipboard with the machine.",
    }),
  }).meta({
    description:
      "What web grants the user from their permissions; viewing is always implied. The session never allows more than the account still holds.",
  }),
});
export type CreateConsoleSession = z.output<typeof createConsoleSessionSchema>;

export const revokeConsoleSessionsSchema = request("RevokeConsoleSessionsDto", {
  ownerUserIds: accountIdsSchema.meta({
    description:
      "Accounts whose open consoles close and whose unopened sessions and mints in flight are refused.",
  }),
});
export type RevokeConsoleSessions = z.output<
  typeof revokeConsoleSessionsSchema
>;

import { z } from "zod";
import { accountIdsSchema } from "../contracts/accounts";
import {
  answerSide,
  named,
  request,
  requestSide,
  type Side,
} from "../contracts/schema";
import { keyboardLayouts } from "./limits";

export const updateConsoleSettingsSchema = request("UpdateConsoleSettingsDto", {
  keyboardLayout: z.enum(keyboardLayouts).meta({
    description: "The keyboard layout of the guest.",
  }),
});
export type UpdateConsoleSettings = z.output<
  typeof updateConsoleSettingsSchema
>;

const capabilitiesSchema = (side: Side) =>
  side.object("ConsoleCapabilitiesDto", {
    control: z.boolean().meta({
      description: "Send keyboard and pointer input.",
    }),
    clipboard: z.boolean().meta({
      description: "Share the clipboard with the machine.",
    }),
  });

export const createConsoleSessionSchema = request("CreateConsoleSessionDto", {
  capabilities: capabilitiesSchema(requestSide).meta({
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

// ---------- answers ----------

const clipboardState = z.enum([
  "agent-connected",
  "agent-disconnected",
  "unavailable",
]);
const pointer = z.enum(["tablet", "relative-only"]);

/** Whether an automation holds a machine's console. */
export const consoleAutomationSchema = named("ConsoleAutomationDto", {
  automation: z.enum(["idle", "active"]).meta({
    description:
      "`active` while an automation holds the console and its resolution: viewers cannot resize it.",
  }),
  viewerInput: z.enum(["allow", "block"]).meta({
    description:
      "`block`: viewers’ key and pointer input is dropped while an automation holds the console. Their view and clipboard are unaffected. `allow` while idle.",
  }),
});
export type ConsoleAutomation = z.output<typeof consoleAutomationSchema>;

/** A small picture of a machine's screen. */
export const machineScreenshotSchema = named("MachineScreenshotDto", {
  pngBase64: z.base64().meta({ description: "A PNG, base64 encoded." }),
  width: z.int().positive(),
  height: z.int().positive(),
});
export type MachineScreenshot = z.output<typeof machineScreenshotSchema>;

/** What a machine's console can do now and after its next start. */
export const machineConsoleInfoSchema = named("MachineConsoleInfoDto", {
  vnc: named("ConsoleVncDto", {
    state: z
      .enum(["ready", "restart-required", "setup-required", "unreachable"])
      .meta({
        description:
          "`ready`: the console can open. `restart-required`: the machine’s definition is set up but the running machine has to restart first. `setup-required` and `unreachable`: see `reason`.",
      }),
    reason: z
      .enum(["no-vnc", "tcp-listen", "not-shared", "outside-mounts"])
      .nullable()
      .meta({
        description:
          "Why a console that is not ready is not: `no-vnc`, `tcp-listen` and `not-shared` need a console setup; `outside-mounts` means the socket is outside the directories this orchestrator can reach. Null otherwise.",
      }),
    hasPassword: z.boolean().nullable().meta({
      description:
        "Whether the machine has a VNC password set outside Rebroid. Null unless `state` is `ready`. The password itself is never returned.",
    }),
  }),
  pointer: pointer.meta({
    description:
      "`tablet` when the machine has an absolute pointer; `relative-only` otherwise, so a viewer has to capture the pointer.",
  }),
  clipboard: named("ConsoleClipboardDto", {
    state: clipboardState,
    reason: z
      .enum([
        "no-channel",
        "spice-agent-channel",
        "host-too-old",
        "copypaste-off",
      ])
      .nullable()
      .meta({
        description:
          "Why the clipboard is unavailable (`state` is `unavailable`): no agent channel, SPICE owns the agent channel, the host has libvirt older than 8.4 or QEMU older than 6.1, or the agent channel does not share the clipboard (console setup turns it on). Null otherwise.",
      }),
  }),
  keyboardLayout: z.enum(keyboardLayouts).meta({
    description:
      "The keyboard layout of the guest, which automations type with. `us` when none was set.",
  }),
  automation: consoleAutomationSchema.meta({
    description:
      "Whether an automation holds the machine’s console now, and whether it blocks viewers’ key and pointer input.",
  }),
});
export type MachineConsoleInfo = z.output<typeof machineConsoleInfoSchema>;

export const consoleSettingsSchema = named("ConsoleSettingsDto", {
  keyboardLayout: z.enum(keyboardLayouts),
});
export type ConsoleSettings = z.output<typeof consoleSettingsSchema>;

export const consoleSetupResponseSchema = named("ConsoleSetupResponseDto", {
  appliesAt: z.enum(["next-start", "already"]).meta({
    description:
      "`next-start`: the machine’s definition is set up (or was changed) and the console works from the next start; a running machine has to be restarted, which Rebroid never does itself. `already`: nothing to do.",
  }),
});
export type ConsoleSetupResponse = z.output<typeof consoleSetupResponseSchema>;

export const consoleSessionSchema = named("ConsoleSessionDto", {
  sessionId: z.string().meta({ format: "uuid" }),
  path: z.string().meta({
    description:
      "The path of the browser WebSocket on the public host, `/console/vm/sessions/<sessionId>`.",
  }),
  expiresAt: z.string().meta({
    format: "date-time",
    description: "The session can be opened once, until this time.",
  }),
  capabilities: capabilitiesSchema(answerSide).meta({
    description:
      "What the console allows the viewer to do, which can be less than was asked for.",
  }),
  clipboard: clipboardState.meta({
    description:
      "The clipboard channel. `agent-disconnected` still counts as available: the guest agent may connect later.",
  }),
  pointer: pointer.meta({
    description: "Whether the machine has an absolute pointer.",
  }),
  resizable: z.enum(["unknown"]).meta({
    description: "Whether the guest follows a resize; not known yet.",
  }),
});
export type ConsoleSession = z.output<typeof consoleSessionSchema>;

export const revokedConsoleSessionsSchema = named("RevokedConsoleSessionsDto", {
  revoked: z.number().meta({
    description: "Consoles closed and unopened sessions forgotten.",
  }),
});
export type RevokedConsoleSessions = z.output<
  typeof revokedConsoleSessionsSchema
>;

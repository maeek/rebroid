import { z } from "zod";
import { accountIdsSchema } from "../contracts/accounts";
import {
  askSignInField,
  browserSignInField,
  usedSignInField,
} from "../contracts/remote-desktops";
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

const protocol = z.enum(["vnc", "rdp"]);
/** What a console session speaks: VNC of the hypervisor, or RDP of the guest. */
export type ConsoleProtocol = z.output<typeof protocol>;

export const createConsoleSessionSchema = request("CreateConsoleSessionDto", {
  capabilities: capabilitiesSchema(requestSide).meta({
    description:
      "What web grants the user from their permissions; viewing is always implied. The session never allows more than the account still holds. `rdp` needs both.",
  }),
  protocol: protocol.default("vnc").meta({
    description:
      "`vnc`: the machine’s console on its host. `rdp`: Remote Desktop of the guest, which the browser signs in to itself.",
  }),
  duringAutomation: z.boolean().default(false).meta({
    description:
      "Open `rdp` also while a workflow uses the machine without blocking viewers’ input. Not used for `vnc`.",
  }),
  askSignIn: askSignInField,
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

/** The SHA-256 of a certificate, as Rebroid writes it everywhere. */
const fingerprint = /^[0-9a-f]{64}$/;

export const trustRdpCertificateSchema = request("TrustRdpCertificateDto", {
  fingerprint: z.string().regex(fingerprint).meta({
    description:
      "The SHA-256 fingerprint to trust from now on, in lower-case hexadecimal.",
  }),
});
export type TrustRdpCertificate = z.output<typeof trustRdpCertificateSchema>;

export const updateRdpAddressSchema = request("UpdateRdpAddressDto", {
  address: z.string().trim().min(1).max(45).nullable().meta({
    description:
      "The IP address of the guest. Null uses the addresses that its host finds.",
  }),
});
export type UpdateRdpAddress = z.output<typeof updateRdpAddressSchema>;

export const chooseRdpSignInSchema = request("ChooseRdpSignInDto", {
  address: z.string().max(45).nullable().meta({
    description:
      "The entered address that the caller saw, as in `storedAddress`. The sign-in is for no other one.",
  }),
  signInId: z.uuid().nullable().meta({
    description:
      "The saved sign-in that the caller uses for RDP of this machine from now on. Null asks each time. It concerns nobody but the caller.",
  }),
});
export type ChooseRdpSignIn = z.output<typeof chooseRdpSignInSchema>;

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
  protocol: protocol.meta({
    description:
      "What the WebSocket carries: RFB for `vnc`, RDCleanPath and then RDP for `rdp`.",
  }),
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
      "The clipboard channel of the VNC console. `agent-disconnected` still counts as available: the guest agent may connect later.",
  }),
  pointer: pointer.meta({
    description:
      "Whether the machine has an absolute pointer for the VNC console.",
  }),
  resizable: z.enum(["unknown"]).meta({
    description: "Whether the guest follows a resize; not known yet.",
  }),
  signIn: browserSignInField,
});
export type ConsoleSession = z.output<typeof consoleSessionSchema>;

/** Which certificate of the guest's RDP server Rebroid trusts. */
export const machineRdpCertificateSchema = named("MachineRdpCertificateDto", {
  state: z.enum(["none", "pinned", "changed"]).meta({
    description:
      "`none`: the first certificate that a session uses is remembered. `changed`: the guest offered another one than `pinned` in the last 10 minutes, and no session opens until `offered` is trusted.",
  }),
  pinned: z.string().nullable().meta({
    description:
      "The SHA-256 fingerprint of the trusted certificate, in lower-case hexadecimal. Null when there is none.",
  }),
  offered: z.string().nullable().meta({
    description:
      "The fingerprint of the certificate the guest offered instead. Null unless `state` is `changed`.",
  }),
});
export type MachineRdpCertificate = z.output<
  typeof machineRdpCertificateSchema
>;

/** Whether Remote Desktop of a machine's guest can open, and what it needs. */
export const machineRdpInfoSchema = named("MachineRdpInfoDto", {
  state: z.enum(["available", "no-address", "unsupported", "off"]).meta({
    description:
      "`available`: Rebroid knows an address to try; the guest may still refuse. `no-address`: the host knows none and none is stored. `unsupported`: Rebroid cannot reach the network of the host’s guests. `off`: the machine is not running.",
  }),
  addresses: z.array(z.string()).meta({
    description:
      "The addresses the host finds for the guest, best first. Empty unless the machine runs on a supported host.",
  }),
  storedAddress: z.string().nullable().meta({
    description:
      "The address an administrator entered, which is used instead of `addresses`. Null when there is none.",
  }),
  certificate: machineRdpCertificateSchema,
  signInId: usedSignInField,
});
export type MachineRdpInfo = z.output<typeof machineRdpInfoSchema>;

export const rdpAddressSchema = named("RdpAddressDto", {
  address: z.string().nullable(),
});
export type RdpAddress = z.output<typeof rdpAddressSchema>;

export const rdpSignInSchema = named("RdpSignInDto", {
  signInId: usedSignInField,
});
export type RdpSignIn = z.output<typeof rdpSignInSchema>;

export const revokedConsoleSessionsSchema = named("RevokedConsoleSessionsDto", {
  revoked: z.number().meta({
    description: "Consoles closed and unopened sessions forgotten.",
  }),
});
export type RevokedConsoleSessions = z.output<
  typeof revokedConsoleSessionsSchema
>;

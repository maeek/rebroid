import { z } from "zod";
import { accountIdsSchema } from "./accounts";
import {
  displayNameField,
  isoDateTimeField,
  machineColorField,
  machineColorInputField,
} from "./fields";
import { keyboardLayouts } from "../virtual-machines/limits";
import {
  isRemoteDesktopHost,
  remoteDesktopCheckSteps,
  remoteDesktopEffects,
  remoteDesktopHostStates,
  remoteDesktopLimits,
  remoteDesktopProtocols,
} from "./remote-desktop-values";
import { localHostId } from "./host-values";
import { named, openEnum, request } from "./schema";

/**
 * Remote desktops: computers that Rebroid only connects to, over RDP, VNC or
 * SSH. The connections that belong to a virtual machine share the shapes here
 * and are in `virtual-machines/connections`.
 */

export const remoteDesktopHostField = z
  .string()
  .trim()
  .refine(isRemoteDesktopHost, { error: "Enter a host name or an IP address." })
  .meta({
    description: "A host name or an IP address.",
    example: "192.168.1.20",
  });

const connectingHostField = z
  .union([z.literal(localHostId), z.uuid()])
  .optional()
  .meta({
    description:
      "The host that connects: `local` is the server that Rebroid runs on, and any other is the host of an agent where an administrator turned remote desktops on. The same address seen from another host is another computer. Left out, a new one connects from `local` and a saved one stays as it is.",
    example: "local",
  });

const settingsShape = {
  serverSshPort: z.number().int().min(1).max(65_535).nullable().meta({
    description:
      "The port that SSH connections may open on Rebroid's own server, at an address that other computers reach it at. Null refuses the server itself.",
    example: 22,
  }),
};

/** What administrators decide for the remote desktops of everybody. */
export const updateRemoteDesktopSettingsSchema = request(
  "UpdateRemoteDesktopSettingsDto",
  settingsShape,
);
export const remoteDesktopSettingsSchema = named(
  "RemoteDesktopSettingsDto",
  settingsShape,
);
export type RemoteDesktopSettings = z.output<
  typeof remoteDesktopSettingsSchema
>;

const optionFields = {
  command: z
    .string()
    .trim()
    .max(remoteDesktopLimits.command)
    .regex(/^[^\r\n\0]*$/)
    .default("")
    .meta({
      description:
        "SSH: runs in the terminal instead of the user's shell. Empty starts the shell.",
      example: "tmux new -A -s main",
    }),
  viewOnly: z.boolean().default(false).meta({
    description: "VNC: shows the screen and sends no keys, pointer or text.",
  }),
  exclusive: z.boolean().default(false).meta({
    description: "VNC: asks the server to disconnect its other viewers.",
  }),
  keyboardLayout: z.enum(keyboardLayouts).nullable().default(null).meta({
    description:
      "RDP: the keyboard layout to ask the computer for. Null leaves it to the computer.",
  }),
  effects: z.enum(remoteDesktopEffects).default("standard").meta({
    description:
      "RDP: `reduced` leaves out the wallpaper, themes and animations, and `full` asks for all of them.",
  }),
};
const optionsSchema = request("RemoteDesktopOptionsInputDto", optionFields);

/** Settings of one protocol are kept and ignored while the connection uses another. */
export const remoteDesktopOptionsSchema = named("RemoteDesktopOptionsDto", {
  command: z.string(),
  viewOnly: z.boolean(),
  exclusive: z.boolean(),
  keyboardLayout: openEnum(keyboardLayouts).nullable(),
  effects: openEnum(remoteDesktopEffects),
});
export type RemoteDesktopOptions = z.output<typeof optionsSchema>;

/** Reads stored options. Whatever is missing or unknown takes its default. */
export const readRemoteDesktopOptions = (
  stored: unknown,
): RemoteDesktopOptions => {
  const known: Record<string, unknown> =
    typeof stored === "object" && stored !== null ? { ...stored } : {};
  for (const [name, field] of Object.entries(optionFields))
    if (!field.safeParse(known[name]).success) delete known[name];
  return z.object(optionFields).parse(known);
};

/** What both forms of a remote desktop save beside the address. */
export const remoteDesktopFields = {
  name: displayNameField.meta({ example: "Office PC" }),
  protocol: z.enum(remoteDesktopProtocols),
  port: z.int().min(1).max(65_535),
  username: z
    .string()
    .trim()
    .max(remoteDesktopLimits.username)
    .default("")
    .meta({
      description: "Filled in when Rebroid asks for the sign-in.",
    }),
  options: optionsSchema.prefault({}),
  signInId: z.uuid().nullable().default(null).meta({
    description:
      "The saved sign-in that the caller uses here. Null asks each time. It concerns nobody but the caller.",
  }),
};

/** Which saved sign-in the caller uses on a connection. */
export const usedSignInField = z.string().nullable().meta({
  description: "The saved sign-in that the caller uses here.",
});

/** What both kinds of a remote desktop answer beside the address. */
export const remoteDesktopViewFields = {
  username: z.string(),
  options: remoteDesktopOptionsSchema,
  signInId: usedSignInField,
};

/**
 * The caller's own saved sign-in, for the one protocol whose browser signs in
 * to the computer itself. It is in no other answer.
 */
export const browserSignInField = named("RemoteDesktopSignInDto", {
  username: z.string(),
  domain: z.string(),
  password: z.string(),
})
  .nullable()
  .meta({
    description:
      "The caller's saved sign-in, for RDP only: there the browser signs in to the computer itself. Null when it has to be asked for, and for every other protocol.",
  });

export const askSignInField = z.boolean().default(false).meta({
  description:
    "Ask for the sign-in also when the caller uses a saved one here, as after it was refused.",
});

export const createRemoteDesktopSchema = request("CreateRemoteDesktopDto", {
  ...remoteDesktopFields,
  color: machineColorField,
  host: remoteDesktopHostField,
  hostId: connectingHostField,
});
export type CreateRemoteDesktop = z.output<typeof createRemoteDesktopSchema>;

export const updateRemoteDesktopSchema = request("UpdateRemoteDesktopDto", {
  ...remoteDesktopFields,
  color: machineColorInputField,
  host: remoteDesktopHostField,
  hostId: connectingHostField,
});
export type UpdateRemoteDesktop = z.output<typeof updateRemoteDesktopSchema>;

/** The SHA-256 of an RDP certificate in hexadecimal, or of an SSH host key as OpenSSH writes it. */
export const trustRemoteDesktopSchema = request("TrustRemoteDesktopDto", {
  fingerprint: z
    .string()
    .regex(/^(?:[0-9a-f]{64}|SHA256:[A-Za-z0-9+/]{43})$/)
    .meta({
      description:
        "The fingerprint to trust from now on. It must be the one the server offered in the last 10 minutes.",
    }),
});
export type TrustRemoteDesktop = z.output<typeof trustRemoteDesktopSchema>;

export const createRemoteDesktopSessionSchema = request(
  "CreateRemoteDesktopSessionDto",
  {
    accountSessionId: z.uuid().meta({
      description:
        "The sign-in the session belongs to. It ends with it, and when the account loses the right to open it.",
    }),
    askSignIn: askSignInField,
  },
);
export type CreateRemoteDesktopSession = z.output<
  typeof createRemoteDesktopSessionSchema
>;

export const revokeRemoteDesktopSessionsSchema = request(
  "RevokeRemoteDesktopSessionsDto",
  { ownerUserIds: accountIdsSchema },
);
export type RevokeRemoteDesktopSessions = z.output<
  typeof revokeRemoteDesktopSessionsSchema
>;

export const removeRemoteDesktopOwnersSchema = request(
  "RemoveRemoteDesktopOwnersDto",
  {
    ownerUserIds: accountIdsSchema.meta({
      description: "Deleted accounts. Their remote desktops are deleted.",
    }),
  },
);
export type RemoveRemoteDesktopOwners = z.output<
  typeof removeRemoteDesktopOwnersSchema
>;

// ---------- answers ----------

/** Which server Rebroid trusts at an address. */
export const remoteDesktopIdentitySchema = named("RemoteDesktopIdentityDto", {
  pinned: z.string().nullable().meta({
    description:
      "The fingerprint of the trusted RDP certificate or SSH host key. Null before the first connection, and always for VNC.",
  }),
  offered: z.string().nullable().meta({
    description:
      "Another fingerprint that the server offered in the last 10 minutes. Nothing opens until it is trusted.",
  }),
});
export type RemoteDesktopIdentity = z.output<
  typeof remoteDesktopIdentitySchema
>;

/** A host that remote desktops connect from. */
const connectingHostFields = {
  name: z.string().nullable().meta({
    description:
      "Null for the server that Rebroid runs on while it has no name of its own, and for a host that is gone.",
  }),
  state: openEnum(remoteDesktopHostStates).meta({
    description:
      "Whether the caller can connect from it now. `away`: its agent is not connected. `off`: an administrator turned remote desktops off there, or the host is gone. `outdated`: its agent needs an update. `not-allowed`: no zone of the caller has it.",
  }),
};

export const remoteDesktopHostsSchema = named("RemoteDesktopHostsDto", {
  hosts: z
    .array(
      named("RemoteDesktopHostDto", {
        id: z.string(),
        ...connectingHostFields,
      }),
    )
    .meta({
      description:
        "Where the caller can connect from. The server that Rebroid runs on comes first.",
    }),
});
export type RemoteDesktopHosts = z.output<typeof remoteDesktopHostsSchema>;
export type RemoteDesktopHost = RemoteDesktopHosts["hosts"][number];

export const remoteDesktopSchema = named("RemoteDesktopDto", {
  id: z.string(),
  name: z.string(),
  color: machineColorField,
  protocol: openEnum(remoteDesktopProtocols),
  host: z.string(),
  port: z.number(),
  connectsFrom: named("RemoteDesktopConnectsFromDto", {
    hostId: z.string().meta({ example: "local" }),
    ...connectingHostFields,
  }),
  ownerUserId: z.string(),
  ...remoteDesktopViewFields,
  identity: remoteDesktopIdentitySchema,
  lastOpenedAt: isoDateTimeField.nullable(),
  createdAt: isoDateTimeField,
  updatedAt: isoDateTimeField,
});
export type RemoteDesktop = z.output<typeof remoteDesktopSchema>;

export const remoteDesktopsSchema = named("RemoteDesktopsDto", {
  remoteDesktops: z.array(remoteDesktopSchema),
  available: z.boolean().meta({
    description:
      "False without the stream relay, through which the server that Rebroid runs on reaches them. Those behind an agent do not need it.",
  }),
});
export type RemoteDesktops = z.output<typeof remoteDesktopsSchema>;

export const remoteDesktopSessionSchema = named("RemoteDesktopSessionDto", {
  sessionId: z.string(),
  protocol: openEnum(remoteDesktopProtocols),
  path: z.string().meta({
    description:
      "The path of the browser WebSocket on the public host: `/console/remote/sessions/<sessionId>`, or `/console/vm/sessions/<sessionId>` for one that is linked to a virtual machine.",
  }),
  expiresAt: isoDateTimeField.meta({
    description: "The session can be opened once, until this time.",
  }),
  signIn: browserSignInField,
});
export type RemoteDesktopSession = z.output<typeof remoteDesktopSessionSchema>;

export const revokedRemoteDesktopSessionsSchema = named(
  "RevokedRemoteDesktopSessionsDto",
  { revoked: z.number() },
);
export type RevokedRemoteDesktopSessions = z.output<
  typeof revokedRemoteDesktopSessionsSchema
>;

// ---------- diagnostics ----------

/** A connection that the caller tried to open. */
const attemptSchema = named("RemoteDesktopAttemptDto", {
  at: isoDateTimeField,
  problem: z.string().nullable().meta({
    description:
      "Why it did not open, as the close reason of the session. Null when it opened.",
  }),
  methods: z.array(z.string()).nullable().meta({
    description:
      "SSH: the ways to sign in that the server offered. Null when it did not get that far.",
  }),
});
export type RemoteDesktopAttempt = z.output<typeof attemptSchema>;

export const remoteDesktopAttemptsSchema = named("RemoteDesktopAttemptsDto", {
  attempts: z.array(attemptSchema).meta({
    description:
      "The caller's last ten attempts since Rebroid started, the newest first.",
  }),
});
export type RemoteDesktopAttempts = z.output<
  typeof remoteDesktopAttemptsSchema
>;

/** What a check found out about a computer. It never signs in. */
export const remoteDesktopCheckSchema = named("RemoteDesktopCheckDto", {
  checkedAt: isoDateTimeField,
  problem: z.string().nullable().meta({
    description:
      "What is wrong, as the close reason that a session would have. Null when the computer is ready for a sign-in.",
  }),
  steps: z.array(
    named("RemoteDesktopCheckStepDto", {
      step: openEnum(remoteDesktopCheckSteps),
      state: openEnum(["passed", "failed", "skipped"]),
    }),
  ),
  connectMs: z.number().nullable().meta({
    description:
      "How long the connection to the port took, with the lookup of the name.",
  }),
  server: z.string().nullable().meta({
    description:
      "What the server calls itself, such as `OpenSSH_9.6p1` or `RFB 003.008`. The computer chose the text.",
  }),
  algorithms: named("RemoteDesktopAlgorithmsDto", {
    keyExchange: z.string(),
    hostKey: z.string(),
    cipher: z.string(),
  })
    .nullable()
    .meta({ description: "SSH: what both ends agreed on." }),
  fingerprint: z.string().nullable().meta({
    description:
      "The certificate or host key that the computer showed. A check trusts none.",
  }),
});
export type RemoteDesktopCheck = z.output<typeof remoteDesktopCheckSchema>;

/** What web answers the orchestrator about the account of a session, asked when it opens and while it is open. */
export const remoteDesktopAccessSchema = z.object({
  userId: z.string(),
  accountSessionId: z.uuid(),
  open: z.boolean(),
  scope: z.enum(["all", "owner"]),
});
export type RemoteDesktopAccess = z.output<typeof remoteDesktopAccessSchema>;

/** What a browser may send on a session's socket before and beside its binary data. */
export const remoteDesktopClientMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("sign-in"),
    username: z.string().max(remoteDesktopLimits.username).optional(),
    password: z.string().max(remoteDesktopLimits.password).optional(),
    privateKey: z.string().max(remoteDesktopLimits.privateKey).optional(),
    certificate: z.string().max(remoteDesktopLimits.certificate).optional(),
    passphrase: z.string().max(remoteDesktopLimits.password).optional(),
  }),
  z.strictObject({
    type: z.literal("answers"),
    answers: z
      .array(z.string().max(remoteDesktopLimits.password))
      .max(remoteDesktopLimits.prompts),
  }),
  z.strictObject({
    type: z.literal("resize"),
    cols: z
      .int()
      .min(remoteDesktopLimits.terminalColumns.min)
      .max(remoteDesktopLimits.terminalColumns.max),
    rows: z
      .int()
      .min(remoteDesktopLimits.terminalRows.min)
      .max(remoteDesktopLimits.terminalRows.max),
  }),
  z.strictObject({
    type: z.literal("ack"),
    bytes: z.int().positive().max(1_048_576),
  }),
]);

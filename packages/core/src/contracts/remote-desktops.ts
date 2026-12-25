import { z } from "zod";
import { accountIdsSchema } from "./accounts";
import { displayNameField, isoDateTimeField } from "./fields";
import {
  isRemoteDesktopHost,
  remoteDesktopLimits,
  remoteDesktopProtocols,
} from "./remote-desktop-values";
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

/** What both forms of a remote desktop save beside the address. */
export const remoteDesktopFields = {
  name: displayNameField.meta({ example: "Office PC" }),
  protocol: z.enum(remoteDesktopProtocols),
  port: z.int().min(1).max(65_535),
};

export const createRemoteDesktopSchema = request("CreateRemoteDesktopDto", {
  ...remoteDesktopFields,
  host: remoteDesktopHostField,
});
export type CreateRemoteDesktop = z.output<typeof createRemoteDesktopSchema>;

export const updateRemoteDesktopSchema = request("UpdateRemoteDesktopDto", {
  ...remoteDesktopFields,
  host: remoteDesktopHostField,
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

export const remoteDesktopSchema = named("RemoteDesktopDto", {
  id: z.string(),
  name: z.string(),
  protocol: openEnum(remoteDesktopProtocols),
  host: z.string(),
  port: z.number(),
  ownerUserId: z.string(),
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
      "False without the stream relay, through which Rebroid reaches them.",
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
});
export type RemoteDesktopSession = z.output<typeof remoteDesktopSessionSchema>;

export const revokedRemoteDesktopSessionsSchema = named(
  "RevokedRemoteDesktopSessionsDto",
  { revoked: z.number() },
);
export type RevokedRemoteDesktopSessions = z.output<
  typeof revokedRemoteDesktopSessionsSchema
>;

export const removedRemoteDesktopOwnersSchema = named(
  "RemovedRemoteDesktopOwnersDto",
  { removed: z.number() },
);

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

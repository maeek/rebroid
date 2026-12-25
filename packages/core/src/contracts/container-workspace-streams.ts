import { z } from "zod";
import { accountIdSchema, accountIdsSchema } from "./accounts";
import { isoDateTimeField } from "./fields";
import { answerSide, named, request, requestSide, type Side } from "./schema";

/**
 * How the console shows the screen of a container workspace: web asks the
 * orchestrator for a ticket, and a page on the stream origin opens the stream
 * with it.
 */

const rightsSchema = (side: Side) =>
  side.object("WorkspaceStreamRightsDto", {
    control: z.boolean().meta({
      description:
        "Send input and files, and use the clipboard, as far as the workspace offers them.",
    }),
  });
export type WorkspaceStreamRights = z.output<ReturnType<typeof rightsSchema>>;

const isHttpsOrigin = (value: string) =>
  URL.canParse(value) &&
  new URL(value).protocol === "https:" &&
  new URL(value).origin === value;

export const createWorkspaceStreamSchema = request("CreateWorkspaceStreamDto", {
  streamOrigin: z.string().max(300).refine(isHttpsOrigin).meta({
    description: "The origin of the page that may open the stream.",
    example: "https://rebroid.example.com:3444",
  }),
  accountSessionId: z.uuid().meta({
    description:
      "The sign-in the ticket belongs to. The stream ends with it, and when the account loses a right the stream has.",
  }),
  rights: rightsSchema(requestSide),
});
export type CreateWorkspaceStream = z.output<
  typeof createWorkspaceStreamSchema
>;

export const workspaceStreamSchema = named("WorkspaceStreamDto", {
  ticket: z.string().meta({
    description: "Opens one stream, once. It belongs in no address and no log.",
  }),
  path: z.string().meta({
    description: "The page of the stream on the stream origin.",
    example: "/w/7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01/",
  }),
  expiresAt: isoDateTimeField.meta({
    description: "The ticket opens the stream until this time.",
  }),
  offers: named("WorkspaceStreamOffersDto", {
    clipboard: z.boolean(),
    uploads: z.boolean(),
  }).meta({
    description:
      "What the workspace itself allows, whatever the rights of the account.",
  }),
});
export type WorkspaceStream = z.output<typeof workspaceStreamSchema>;

export const revokeWorkspaceStreamsSchema = request(
  "RevokeWorkspaceStreamsDto",
  {
    ownerUserIds: accountIdsSchema.meta({
      description:
        "Accounts whose open streams close and whose tickets and requests for one are refused.",
    }),
  },
);
export type RevokeWorkspaceStreams = z.output<
  typeof revokeWorkspaceStreamsSchema
>;

export const revokedWorkspaceStreamsSchema = named(
  "RevokedWorkspaceStreamsDto",
  {
    revoked: z.number().meta({
      description: "Streams closed and tickets forgotten.",
    }),
  },
);
export type RevokedWorkspaceStreams = z.output<
  typeof revokedWorkspaceStreamsSchema
>;

/** What web answers the orchestrator about the account of a stream: who it is, and what it may do now. */
export const workspaceStreamAccessSchema = z.object({
  userId: accountIdSchema,
  accountSessionId: z.uuid(),
  rights: rightsSchema(answerSide),
});
export type WorkspaceStreamAccess = z.output<
  typeof workspaceStreamAccessSchema
>;

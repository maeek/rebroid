import { z } from "zod";
import { accountIdsSchema } from "./accounts";
import {
  workspaceImageCategories,
  workspaceSizeRange,
} from "./container-workspace-values";
import { displayNameField, isoDateTimeField } from "./fields";
import { named, openEnum, request } from "./schema";
import { engineUnavailableSchema } from "./shared-answers";

/** The requests, answers and live events of container workspaces, which the console calls Containers. */

/** The id of an image Rebroid offers. A newer orchestrator may offer others. */
const imageIdField = z.string().min(1).max(64);

const memoryField = z
  .int()
  .min(workspaceSizeRange.memoryMb.min)
  .max(workspaceSizeRange.memoryMb.max);
const cpusField = z
  .number()
  .min(workspaceSizeRange.cpus.min)
  .max(workspaceSizeRange.cpus.max);

// ---------- answers ----------

export const workspaceStates = [
  "stopped",
  "starting",
  "running",
  "stopping",
  "removing",
  /** It should run, but the container engine does not answer. */
  "unknown",
] as const;
export type WorkspaceState = (typeof workspaceStates)[number];

const pullSchema = named("ContainerWorkspacePullDto", {
  phase: openEnum([
    "contacting-registry",
    "transferring-layers",
    "registering",
  ]),
  layersDone: z.number(),
  layersTotal: z.number().meta({
    description: "The layers heard of so far. It grows while the pull begins.",
  }),
});
export type WorkspacePull = z.output<typeof pullSchema>;

const problemSchema = named("ContainerWorkspaceProblemDto", {
  code: z.string().meta({
    description: "The error code of the change that failed.",
    example: "workspace_network_unavailable",
  }),
  message: z.string(),
});
export type WorkspaceProblem = z.output<typeof problemSchema>;

export const containerWorkspaceSchema = named("ContainerWorkspaceDto", {
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string().nullable(),
  state: openEnum(workspaceStates),
  image: named("ContainerWorkspaceImageDto", {
    id: z.string(),
    name: z.string(),
    digest: z.string(),
    selkiesVersion: z.string(),
    updateAvailable: z.boolean().meta({
      description:
        "Whether Rebroid names a newer image, which the next start uses.",
    }),
  }),
  memoryMb: z.number(),
  cpus: z.number(),
  pull: pullSchema.nullable().meta({
    description: "The image download of a start, or null while there is none.",
  }),
  problem: problemSchema.nullable().meta({
    description:
      "Why the last change failed, or null. Forgotten at the next change and when Rebroid restarts.",
  }),
  lastViewedAt: isoDateTimeField.nullable(),
  stopsAt: isoDateTimeField.nullable().meta({
    description:
      "When the workspace stops because nobody watches it. Null until 5 minutes before, or half of an idle time under 10 minutes.",
  }),
  createdAt: isoDateTimeField,
  updatedAt: isoDateTimeField,
});
export type ContainerWorkspace = z.output<typeof containerWorkspaceSchema>;

export const containerWorkspacesSchema = named("ContainerWorkspacesDto", {
  workspaces: z.array(containerWorkspaceSchema),
  unavailable: engineUnavailableSchema.optional(),
});
export type ContainerWorkspaces = z.output<typeof containerWorkspacesSchema>;

const catalogImageSchema = named("ContainerWorkspaceCatalogImageDto", {
  id: z.string().meta({ example: "browser" }),
  name: z.string().meta({ example: "Chromium" }),
  category: openEnum(workspaceImageCategories),
  digest: z.string(),
  pinnedOn: z.iso.date().meta({
    description: "The day Rebroid chose this digest.",
  }),
  selkiesVersion: z.string(),
  downloadMb: z.number().meta({
    description: "About what the first start of the image downloads, in MB.",
  }),
  defaults: named("ContainerWorkspaceSizeDto", {
    memoryMb: z.number(),
    cpus: z.number(),
  }),
});
export type WorkspaceCatalogImage = z.output<typeof catalogImageSchema>;

export const workspaceCatalogSchema = named("ContainerWorkspaceCatalogDto", {
  images: z.array(catalogImageSchema),
  limits: named("ContainerWorkspaceLimitsDto", {
    maxOpen: z.number(),
    maxCpus: z.number(),
    maxMemoryMb: z.number(),
  }).meta({
    description: "What the running workspaces of one account may use together.",
  }),
  idleMinutes: z.number().nullable().meta({
    description:
      "A workspace stops after this long without a viewer. Null is never.",
  }),
  firewallMissing: z.boolean().meta({
    description:
      "Whether a start is refused because the firewall service is not available.",
  }),
  relayInstalled: z.boolean().meta({
    description:
      "Whether this deployment has the stream relay, which shows a workspace's screen.",
  }),
});
export type WorkspaceCatalog = z.output<typeof workspaceCatalogSchema>;

export const clearedWorkspaceOwnersSchema = named("ClearedWorkspaceOwnersDto", {
  cleared: z.number().meta({
    description: "Workspaces that lost their owner.",
  }),
});
export type ClearedWorkspaceOwners = z.output<
  typeof clearedWorkspaceOwnersSchema
>;

// ---------- requests ----------

export const createContainerWorkspaceSchema = request(
  "CreateContainerWorkspaceDto",
  {
    name: displayNameField.meta({ example: "Research browser" }),
    imageId: imageIdField.meta({ example: "browser" }),
    memoryMb: memoryField.optional().meta({
      description: "The image's default without it.",
      example: 2048,
    }),
    cpus: cpusField.optional().meta({
      description: "The image's default without it.",
      example: 2,
    }),
    start: z.boolean().optional().meta({
      description: "Whether to start it right away. Defaults to true.",
    }),
  },
);
export type CreateContainerWorkspace = z.output<
  typeof createContainerWorkspaceSchema
>;

export const deleteContainerWorkspaceSchema = request(
  "DeleteContainerWorkspaceDto",
  {
    deleteHome: z.boolean().meta({
      description:
        "Whether to delete the home folder too. Otherwise its volume stays on the container engine.",
    }),
  },
);
export type DeleteContainerWorkspace = z.output<
  typeof deleteContainerWorkspaceSchema
>;

export const clearWorkspaceOwnersSchema = request("ClearWorkspaceOwnersDto", {
  ownerUserIds: accountIdsSchema.meta({
    description: "The accounts that were deleted.",
  }),
});
export type ClearWorkspaceOwners = z.output<typeof clearWorkspaceOwnersSchema>;

// ---------- live events ----------

/** What an account sees of its workspaces, on the console's live stream: a snapshot, then each change. */
export const containerWorkspaceEventSchema = z
  .discriminatedUnion("kind", [
    named("ContainerWorkspacesSnapshotEventDto", {
      kind: z.literal("container-workspaces"),
      ...containerWorkspacesSchema.shape,
    }),
    named("ContainerWorkspaceChangedEventDto", {
      kind: z.literal("container-workspace"),
      workspace: containerWorkspaceSchema,
    }),
    named("ContainerWorkspaceRemovedEventDto", {
      kind: z.literal("container-workspace-removed"),
      id: z.string(),
    }),
  ])
  .meta({ id: "ContainerWorkspaceEventDto" });
export type ContainerWorkspaceEvent = z.output<
  typeof containerWorkspaceEventSchema
>;

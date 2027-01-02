import { z } from "zod";
import { accountIdsSchema } from "./accounts";
import { isPrivateNetworkCidr, normalizeIpv4Cidr } from "../firewall/policy";
import { machineColorKeys } from "../machines/colors";
import {
  isReservedWorkspaceVariable,
  isWorkspaceImageReference,
  isWorkspaceVariableName,
  workspaceAudiences,
  workspaceHomeModes,
  workspaceImageCategories,
  workspaceServerStates,
  workspaceSizeRange,
  workspaceTemplateLimits,
} from "./container-workspace-values";
import {
  displayNameField,
  egressGatewayIdField,
  isoDateTimeField,
  machineColorField,
  machineColorInputField,
} from "./fields";
import { localHostId } from "./host-values";
import { named, openEnum, request } from "./schema";
import { engineUnavailableSchema } from "./shared-answers";

/** The requests, answers and live events of container workspaces, which the console calls Containers. */

/** The id of an image Rebroid offers, which has its registry in front when an administrator added that. */
const imageIdField = z.string().min(1).max(128);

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
  /** It should run, but its container engine or agent does not answer. */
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
  color: machineColorField,
  ownerUserId: z.string().nullable(),
  state: openEnum(workspaceStates),
  server: named("ContainerWorkspaceServerDto", {
    id: z.string().meta({
      description: "`local` is the server Rebroid runs on.",
      example: "local",
    }),
    name: z.string().nullable().meta({
      description:
        "Null for Rebroid's own server without a name, and for an agent that was deleted.",
    }),
    state: openEnum(workspaceServerStates),
  }).meta({
    description:
      "Where it ran last. One without saved files may start on another server.",
  }),
  template: named("ContainerWorkspaceTemplateReferenceDto", {
    id: z.string(),
    name: z.string(),
  })
    .nullable()
    .meta({
      description:
        "The template it is made from, or null when that was deleted. It cannot start without one.",
    }),
  keepsHome: z.boolean().meta({
    description:
      "Whether its home folder outlives a stop. Decided when the workspace is made.",
  }),
  cleanRun: z.boolean().meta({
    description:
      "Whether it runs without its saved home folder this time. The files of this run go at the stop, and the saved ones stay.",
  }),
  idleLimit: named("ContainerWorkspaceIdleLimitDto", {
    minutes: z.number().nullable().meta({
      description: "It stops after this long without a viewer. Null is never.",
    }),
    inheritedMinutes: z.number().nullable().meta({
      description:
        "What its template and the deployment say, which counts without a limit of its own. Null is never.",
    }),
    own: z.boolean().meta({
      description: "Whether the workspace has a limit of its own.",
    }),
  }),
  image: named("ContainerWorkspaceImageDto", {
    id: z.string().meta({
      description:
        "The id in the catalogue, or empty for an image of an administrator's own.",
    }),
    name: z.string(),
    digest: z.string(),
    selkiesVersion: z.string(),
    updateAvailable: z.boolean().meta({
      description:
        "Whether Rebroid names a newer image, which the next start uses.",
    }),
  }),
  files: named("ContainerWorkspaceFilesDto", {
    uploads: z.boolean(),
    downloads: z.boolean(),
  }).meta({
    description:
      "Whether it takes files and gives them. What its template says at a start counts until the next one.",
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
  usedByWorkflow: z.boolean().meta({
    description:
      "Whether a workflow uses its screen now. People see the screen then, and their mouse and keyboard do nothing.",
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
  description: z.string().meta({
    description:
      "What the registry says of it. Empty for the images of this release, which the console describes.",
  }),
  registry: z.string().nullable().meta({
    description:
      "The name of the added registry it comes from, or null for the images of this release.",
  }),
  digest: z.string().meta({ description: "Empty when it is not pinned." }),
  pinnedOn: z.iso.date().nullable().meta({
    description:
      "The day Rebroid chose this digest, or null for an image of an added registry.",
  }),
  takesArguments: z.boolean().meta({
    description:
      "Whether a template can add arguments to the start of the app.",
  }),
  downloadMb: z.number().nullable().meta({
    description:
      "About what the first start of the image downloads, in MB. Null when it is not known.",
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
      "A workspace stops after this long without a viewer, unless its template says otherwise. Null is never.",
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

// ---------- templates ----------

const variableField = request("WorkspaceVariableDto", {
  name: z
    .string()
    .refine(isWorkspaceVariableName, {
      error: "A name has letters, digits and underscores.",
    })
    .refine((name) => !isReservedWorkspaceVariable(name), {
      error: "Rebroid sets this variable itself.",
    }),
  value: z
    .string()
    .max(workspaceTemplateLimits.variableValue)
    .regex(/^[^\0\r\n]*$/),
});
export type WorkspaceVariable = z.output<typeof variableField>;

/** Everything about a template that only administrators see. */
export const workspaceTemplateSettingsSchema = request(
  "WorkspaceTemplateSettingsDto",
  {
    memoryMb: memoryField,
    cpus: cpusField,
    idleMinutes: z
      .int()
      .min(0)
      .max(workspaceTemplateLimits.idleMinutes.max)
      .nullable()
      .meta({
        description:
          "Its containers stop after this long without a viewer. 0 is never, and null follows the deployment.",
      }),
    clipboard: z.boolean(),
    uploads: z.boolean(),
    downloads: z.boolean(),
    network: request("WorkspaceTemplateNetworkDto", {
      internet: z.boolean(),
      localNetworks: z
        .array(
          z
            .string()
            .max(64)
            .refine(
              (value) =>
                normalizeIpv4Cidr(value) !== null &&
                isPrivateNetworkCidr(value),
              {
                error:
                  "Each entry must be an IPv4 address or range of a local network.",
              },
            ),
        )
        .max(workspaceTemplateLimits.localNetworks)
        .meta({
          description:
            "Local addresses its containers may reach. The server and Rebroid stay blocked.",
          example: ["192.168.1.0/24"],
        }),
      allLocalNetworks: z.boolean().meta({
        description:
          "Its containers may reach every local network, whatever localNetworks lists. The server and Rebroid stay blocked.",
      }),
      egressGatewayId: egressGatewayIdField.nullable().meta({
        description:
          "The egress gateway its internet traffic goes through, or null for the server's own connection.",
      }),
    }),
    appArguments: z
      .string()
      .max(workspaceTemplateLimits.appArguments)
      .regex(/^[^\0\r\n]*$/)
      .meta({
        description:
          "Added to the start of the app, for images of the catalogue that take arguments.",
        example: "--kiosk https://example.com",
      }),
    environment: z
      .array(variableField)
      .max(workspaceTemplateLimits.variables)
      .refine(
        (variables) =>
          new Set(variables.map(({ name }) => name)).size === variables.length,
        { error: "Each variable can be set once." },
      ),
    command: z
      .array(
        z
          .string()
          .min(1)
          .max(workspaceTemplateLimits.commandArgument)
          .regex(/^[^\0]*$/),
      )
      .max(workspaceTemplateLimits.commandArguments)
      .meta({
        description:
          "The command of the container, or empty for the image's own. In the images of the catalogue it runs beside the app, and the container stops when it ends.",
      }),
  },
);
export type WorkspaceTemplateSettings = z.output<
  typeof workspaceTemplateSettingsSchema
>;

const templateServersField = z
  .array(z.union([z.literal(localHostId), z.uuid()]))
  .min(1)
  .max(workspaceTemplateLimits.servers)
  .nullable();
const templateServersNote =
  "The ids of the servers its containers may run on, and null for every one. `local` is the server Rebroid runs on. Rebroid starts each on the one with the most free memory that the account may use.";

export const saveWorkspaceTemplateSchema = request("SaveWorkspaceTemplateDto", {
  name: displayNameField.meta({ example: "Research browser" }),
  color: machineColorInputField,
  description: z.string().max(workspaceTemplateLimits.description),
  enabled: z.boolean().meta({
    description:
      "Whether accounts see it and can start containers from it. Administrators always can.",
  }),
  image: z
    .discriminatedUnion("source", [
      request("WorkspaceCatalogueImageDto", {
        source: z.literal("catalogue"),
        id: imageIdField.meta({ example: "firefox" }),
      }),
      request("WorkspaceOwnImageDto", {
        source: z.literal("own"),
        reference: z.string().refine(isWorkspaceImageReference, {
          error: "Enter an image, such as ghcr.io/example/desktop:1.0.",
        }),
      }),
    ])
    .meta({ id: "WorkspaceTemplateImageInputDto" }),
  servers: templateServersField.optional().meta({
    description: `${templateServersNote} Without it a new template runs on Rebroid's own server, and another keeps what it has.`,
    example: ["local"],
  }),
  home: z.enum(workspaceHomeModes),
  containersPerUser: z
    .int()
    .min(workspaceTemplateLimits.containersPerUser.min)
    .max(workspaceTemplateLimits.containersPerUser.max),
  audience: z.enum(workspaceAudiences),
  groupIds: z
    .array(z.string().regex(/^[A-Za-z0-9_-]{1,200}$/))
    .max(workspaceTemplateLimits.groups)
    .meta({
      description:
        "The account groups that may use it when `audience` is `groups`. An empty list is nobody.",
    }),
  settings: workspaceTemplateSettingsSchema,
});
export type SaveWorkspaceTemplate = z.output<
  typeof saveWorkspaceTemplateSchema
>;

export const workspaceTemplateSchema = named("WorkspaceTemplateDto", {
  id: z.string(),
  name: z.string(),
  color: machineColorField,
  description: z.string(),
  enabled: z.boolean(),
  image: named("WorkspaceTemplateImageDto", {
    id: z.string().nullable().meta({
      description: "The id in the catalogue, or null for an own image.",
    }),
    name: z.string(),
    category: openEnum(workspaceImageCategories).nullable(),
    downloadMb: z.number().nullable().meta({
      description:
        "About what the first start downloads, in MB. Null when it is not known.",
    }),
  }),
  home: openEnum(workspaceHomeModes),
  containersPerUser: z.number(),
  idleMinutes: z.number().nullable().meta({
    description:
      "When its containers stop without a viewer, after the deployment's setting is applied. Null is never.",
  }),
  needsFirewall: z.boolean().meta({
    description:
      "Whether a start is refused because the firewall service is not available.",
  }),
  management: named("WorkspaceTemplateManagementDto", {
    audience: openEnum(workspaceAudiences),
    groupIds: z.array(z.string()),
    imageReference: z.string().nullable().meta({
      description: "The own image, or null for one of the catalogue.",
    }),
    settings: workspaceTemplateSettingsSchema.nullable().meta({
      description:
        "Null when this release cannot read what was saved. The template cannot start until it is saved again.",
    }),
    containers: z.number().meta({
      description: "How many containers accounts have from it.",
    }),
    servers: z.array(z.string()).nullable().meta({
      description: templateServersNote,
    }),
  })
    .nullable()
    .meta({ description: "For administrators only, and null for others." }),
  createdAt: isoDateTimeField,
  updatedAt: isoDateTimeField,
});
export type WorkspaceTemplate = z.output<typeof workspaceTemplateSchema>;

export const workspaceTemplatesSchema = named("WorkspaceTemplatesDto", {
  templates: z.array(workspaceTemplateSchema),
});
export type WorkspaceTemplates = z.output<typeof workspaceTemplatesSchema>;

export const workspaceServersSchema = named("ContainerWorkspaceServersDto", {
  servers: z.array(
    named("ContainerWorkspaceServerDetailsDto", {
      id: z.string().meta({ example: "local" }),
      name: z.string().nullable().meta({
        description: "Null for Rebroid's own server without a name.",
      }),
      state: openEnum(workspaceServerStates),
      problem: problemSchema.nullable().meta({
        description:
          "Why no container can start there now, or null. Set only for a server that is `ready`.",
      }),
      freeMemoryMb: z.number().nullable(),
    }),
  ),
});
export type WorkspaceServers = z.output<typeof workspaceServersSchema>;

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
    templateId: z.uuid(),
    keepHome: z.boolean().optional().meta({
      description:
        "Whether the home folder outlives a stop. True without it, and always false for a template with a temporary home.",
    }),
  },
);
export type CreateContainerWorkspace = z.output<
  typeof createContainerWorkspaceSchema
>;

export const startContainerWorkspaceSchema = request(
  "StartContainerWorkspaceDto",
  {
    clean: z.boolean().meta({
      description:
        "Whether to run without the saved home folder this once. A workspace that keeps nothing always does.",
    }),
  },
);
export type StartContainerWorkspace = z.output<
  typeof startContainerWorkspaceSchema
>;

export const setWorkspaceIdleLimitSchema = request("SetWorkspaceIdleLimitDto", {
  minutes: z
    .int()
    .min(0)
    .max(workspaceTemplateLimits.idleMinutes.max)
    .nullable()
    .meta({
      description:
        "It stops after this long without a viewer. 0 is never, and null follows the template.",
    }),
});
export type SetWorkspaceIdleLimit = z.output<
  typeof setWorkspaceIdleLimitSchema
>;

export const setWorkspaceColorSchema = request("SetWorkspaceColorDto", {
  color: z.enum(machineColorKeys).nullable().meta({
    description:
      "The color of its icon. Null is automatic: the color of the first letter of its name.",
  }),
});
export type SetWorkspaceColor = z.output<typeof setWorkspaceColorSchema>;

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

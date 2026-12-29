import { z } from "zod";
import {
  runtimeImageGmsModes,
  runtimeImageKinds,
  runtimeImageSignatureSpoofingStates,
  type RuntimeImageMetadataSource,
} from "../android/redroid-runtime";
import { containerNamePattern } from "./docker-values";
import { isoDateTimeField } from "./fields";
import { named, openEnum, request } from "./schema";

/**
 * The requests and answers of the Docker pages, and the containers that
 * workflows can run on. What Docker itself names, such as a state, a driver or
 * a scope, is text, so that a value of a newer engine does not fail a page.
 */

const labelsField = z.record(z.string(), z.string());

/** What Docker answers about the resource, passed on as it is. */
const inspectField = z.record(z.string(), z.unknown());

// Hosts

export const dockerHostSchema = named("DockerHostDto", {
  id: z.string().meta({
    description: "`local` for the host Rebroid runs on, else a UUID.",
  }),
  name: z.string(),
  isLocal: z.boolean(),
  state: z.enum(["connected", "connecting", "unreachable", "unsupported"]),
  reason: z.string().nullable().meta({
    description: "Why the host is not connected, when that is known.",
  }),
  since: isoDateTimeField.nullable().meta({
    description:
      "Since when another host is connected or unreachable. Never set for the local host.",
  }),
  engine: named("DockerHostEngineDto", {
    serverVersion: z.string().nullable(),
    operatingSystem: z.string().nullable(),
    architecture: z.string().nullable(),
  })
    .nullable()
    .meta({ description: "Set while the host is connected." }),
});
export type DockerHost = z.output<typeof dockerHostSchema>;

// Containers

const containerPortSchema = named("DockerPlatformContainerPortDto", {
  privatePort: z.number(),
  publicPort: z.number().nullable(),
  type: z.string(),
  ip: z.string().nullable(),
});

const containerHeaderFields = {
  id: z.string(),
  shortId: z.string(),
  names: z.array(z.string()),
  state: z.string(),
  managed: z.boolean(),
  orphaned: z.boolean(),
  applicationId: z.string().nullable(),
  component: z.string().nullable(),
  labels: labelsField,
};

export const dockerContainerSchema = named("DockerPlatformContainerDto", {
  ...containerHeaderFields,
  image: z.string(),
  imageId: z.string(),
  command: z.string(),
  createdAt: isoDateTimeField,
  status: z.string(),
  ports: z.array(containerPortSchema),
  networks: z.array(z.string()),
});
export type DockerContainer = z.output<typeof dockerContainerSchema>;

export const dockerListedContainerSchema = named(
  "DockerPlatformListedContainerDto",
  {
    ...dockerContainerSchema.shape,
    ownService: z.boolean().meta({
      description:
        "One of Rebroid's own services, or a container that Rebroid cannot tell from them. It has no terminal and cannot be restarted, killed, paused or renamed.",
    }),
  },
);
export type DockerListedContainer = z.output<
  typeof dockerListedContainerSchema
>;

export const dockerContainerRowSchema = named("DockerPlatformContainerRowDto", {
  ...dockerListedContainerSchema.shape,
  update: z.enum(["available", "current"]).nullable().meta({
    description:
      "What the last check of the registry found for its image, or null when that is not known.",
  }),
  usage: z
    .object({
      cpuPercent: z.number().nullable(),
      memoryBytes: z.number(),
    })
    .nullable()
    .meta({
      description:
        "What it used when it was last measured, within the last minute and a half. CPU is of all CPUs together.",
    }),
});
export type DockerContainerRow = z.output<typeof dockerContainerRowSchema>;

export const startContainerUpdateSchema = request("StartContainerUpdateDto", {
  containerId: z.string().min(1).max(255),
});
export type StartContainerUpdate = z.output<typeof startContainerUpdateSchema>;

export const startedContainerUpdateSchema = named(
  "DockerContainerUpdateStartDto",
  { id: z.string() },
);
export type StartedContainerUpdate = z.output<
  typeof startedContainerUpdateSchema
>;

export const containerUpdateSchema = named("DockerContainerUpdateDto", {
  id: z.string(),
  containerId: z.string().meta({
    description:
      "The container that is updated, then the one that took its place.",
  }),
  name: z.string(),
  image: z.string(),
  phase: openEnum([
    "queued",
    "pulling",
    "replacing",
    "checking",
    "updated",
    "unchanged",
    "restored",
    "failed",
  ]).meta({
    description:
      "It has ended with `updated`, `unchanged`, `restored` or `failed`. After `restored` the old container runs again.",
  }),
  message: z.string().nullable(),
});
export type ContainerUpdate = z.output<typeof containerUpdateSchema>;

export const containerUpdateCheckSchema = named(
  "DockerContainerUpdateCheckDto",
  {
    checked: z.number().meta({ description: "How many images were checked." }),
    available: z.number().meta({
      description: "How many containers have a newer image.",
    }),
    failed: z.number().meta({
      description: "How many images no registry answered for.",
    }),
  },
);
export type ContainerUpdateCheck = z.output<typeof containerUpdateCheckSchema>;

/** The known ways from inside a container to its host or to Rebroid's data. */
export const containerHostAccessKinds = [
  "privileged",
  "process-namespace",
  "ipc-namespace",
  "capability",
  "device",
  "engine-socket",
  "host-path",
  "rebroid-data",
] as const;

const containerAccessSchema = named("DockerPlatformContainerAccessDto", {
  ownService: z.boolean().meta({
    description:
      "One of Rebroid's own services. It has no terminal and cannot be restarted, killed, paused or renamed.",
  }),
  hostAccess: z.enum(containerHostAccessKinds).nullable().meta({
    description:
      "How a shell in this container could reach its host, or null when no known way exists.",
  }),
});
export type DockerContainerAccess = z.output<typeof containerAccessSchema>;

export const dockerContainerSummarySchema = named(
  "DockerPlatformContainerSummaryDto",
  {
    container: named("DockerPlatformContainerHeaderDto", containerHeaderFields),
    startedAt: isoDateTimeField.nullable(),
  },
);
export type DockerContainerSummary = z.output<
  typeof dockerContainerSummarySchema
>;

export const dockerContainerLogSchema = named("DockerPlatformContainerLogDto", {
  source: z.literal("container"),
  collectedAt: isoDateTimeField,
  entries: z.array(
    named("DockerPlatformContainerLogEntryDto", {
      stream: z.enum(["stdout", "stderr"]),
      timestamp: isoDateTimeField.nullable(),
      text: z.string(),
    }),
  ),
});
export type DockerContainerLog = z.output<typeof dockerContainerLogSchema>;

export const dockerContainerStatsSchema = named(
  "DockerPlatformContainerStatsDto",
  {
    cpuUsagePercent: z.number(),
    memoryUsageBytes: z.number(),
    memoryLimitBytes: z.number().nullable(),
    networkRxBytes: z.number(),
    networkTxBytes: z.number(),
    collectedAt: isoDateTimeField,
  },
);
export type DockerContainerStats = z.output<typeof dockerContainerStatsSchema>;

export const dockerContainerProcessesSchema = named(
  "DockerPlatformContainerProcessesDto",
  {
    titles: z.array(z.string()).meta({
      description: "The headings of the columns, which differ between hosts.",
    }),
    processes: z.array(z.array(z.string())).meta({
      description: "One row for each process, with a value for each title.",
    }),
  },
);
export type DockerContainerProcesses = z.output<
  typeof dockerContainerProcessesSchema
>;

export const dockerContainerStartSchema = named(
  "DockerPlatformStartResponseDto",
  { id: z.string(), started: z.boolean() },
);
export type DockerContainerStart = z.output<typeof dockerContainerStartSchema>;

export const dockerContainerStopSchema = named(
  "DockerPlatformStopResponseDto",
  { id: z.string(), stopped: z.boolean() },
);
export type DockerContainerStop = z.output<typeof dockerContainerStopSchema>;

/** Restarted, killed, paused, resumed or renamed. */
export const dockerContainerChangeSchema = named(
  "DockerPlatformContainerChangeResponseDto",
  { id: z.string(), changed: z.boolean() },
);
export type DockerContainerChange = z.output<
  typeof dockerContainerChangeSchema
>;

export const renameDockerContainerSchema = request("RenameDockerContainerDto", {
  name: z.string().trim().regex(containerNamePattern),
});
export type RenameDockerContainer = z.output<
  typeof renameDockerContainerSchema
>;

export const workflowContainerSchema = named("WorkflowContainerDto", {
  id: z.string(),
  name: z.string(),
  image: z.string(),
  composeProject: z.string().nullable(),
});
export type WorkflowContainer = z.output<typeof workflowContainerSchema>;

// Images

const runtimeImageMetadataSchema = named("RuntimeImageMetadataDto", {
  runtimeKind: openEnum(runtimeImageKinds),
  androidVersion: z.string().nullable(),
  architecture: z.string().nullable(),
  gmsMode: openEnum(runtimeImageGmsModes),
  signatureSpoofing: openEnum(runtimeImageSignatureSpoofingStates),
});

const imageFields = {
  id: z.string(),
  shortId: z.string(),
  repoTags: z.array(z.string()),
  repoDigests: z.array(z.string()),
  sizeBytes: z.number(),
  sharedSizeBytes: z.number(),
  virtualSizeBytes: z.number(),
  createdAt: isoDateTimeField,
  labels: labelsField,
  managed: z.boolean(),
  containers: z.number(),
  runtimeMetadata: runtimeImageMetadataSchema.nullable(),
  runtimeMetadataSource: z
    .enum([
      "stored",
      "labels",
      "name",
    ] satisfies readonly RuntimeImageMetadataSource[])
    .nullable(),
};

const imageSchema = named("DockerPlatformImageDto", imageFields);
export type DockerImage = z.output<typeof imageSchema>;

const imageApplicationSchema = named("DockerPlatformImageApplicationDto", {
  id: z.string(),
  name: z.string(),
});

export const dockerInventoryImageSchema = named(
  "DockerPlatformInventoryImageDto",
  {
    ...imageFields,
    applications: z.array(imageApplicationSchema).meta({
      description:
        "Devices configured to run this image, including devices whose container is removed.",
    }),
  },
);
export type DockerInventoryImage = z.output<typeof dockerInventoryImageSchema>;

export const dockerImageDetailsSchema = named("DockerPlatformImageDetailsDto", {
  image: dockerInventoryImageSchema,
  inspect: inspectField,
  relatedContainers: z.array(dockerListedContainerSchema),
});
export type DockerImageDetails = z.output<typeof dockerImageDetailsSchema>;

// Networks

export const dockerNetworkSchema = named("DockerPlatformNetworkDto", {
  id: z.string(),
  shortId: z.string(),
  name: z.string(),
  driver: z.string(),
  scope: z.string(),
  createdAt: isoDateTimeField.nullable(),
  internal: z.boolean(),
  attachable: z.boolean(),
  ingress: z.boolean(),
  labels: labelsField,
  managed: z.boolean(),
  containers: z.array(z.string()),
  subnets: z.array(z.string()),
  gateways: z.array(z.string()),
});
export type DockerNetwork = z.output<typeof dockerNetworkSchema>;

export const dockerNetworkDetailsSchema = named(
  "DockerPlatformNetworkDetailsDto",
  {
    network: dockerNetworkSchema,
    inspect: inspectField,
    relatedContainers: z.array(dockerListedContainerSchema),
  },
);
export type DockerNetworkDetails = z.output<typeof dockerNetworkDetailsSchema>;

export const dockerNetworkDetachSchema = named(
  "DockerPlatformNetworkDetachResponseDto",
  { networkId: z.string(), containerId: z.string(), detached: z.boolean() },
);
export type DockerNetworkDetach = z.output<typeof dockerNetworkDetachSchema>;

export const dockerContainerDetailsSchema = named(
  "DockerPlatformContainerDetailsDto",
  {
    container: dockerContainerSchema,
    inspect: inspectField,
    relatedImage: imageSchema.nullable(),
    relatedNetworks: z.array(dockerNetworkSchema),
    access: containerAccessSchema.nullable().meta({
      description:
        "Null for a container of another host, and while Rebroid cannot tell which containers are its own.",
    }),
  },
);
export type DockerContainerDetails = z.output<
  typeof dockerContainerDetailsSchema
>;

// Volumes

const volumeSizeSchema = named("DockerVolumeSizeEstimateDto", {
  volumeName: z.string(),
  bytes: z.number().nullable().meta({
    description: "Bytes the volume used when last measured.",
  }),
  measuredAt: isoDateTimeField.nullable(),
  state: z
    .enum(["measured", "measuring", "failed", "unavailable", "unknown"])
    .meta({
      description:
        "Sizes are measured only on request or by a scheduled maintenance task. measured: measured at measuredAt; measuring: waiting for or in the running measurement, keeping any older size; failed: the last attempt failed (see failure), keeping any older size; unavailable: never measured, and no volume helper image is available (the orchestrator runs outside a container and BACKUP_HELPER_IMAGE is unset); unknown: never measured.",
    }),
  failure: named("DockerVolumeSizeFailureDto", {
    reason: z.string().meta({
      description: "Why the size helper could not measure the volume.",
    }),
    failedAt: isoDateTimeField,
  }).nullable(),
});
export type DockerVolumeSize = z.output<typeof volumeSizeSchema>;

export const dockerVolumeSchema = named("DockerPlatformVolumeDto", {
  name: z.string(),
  driver: z.string(),
  scope: z.string(),
  createdAt: isoDateTimeField.nullable(),
  labels: labelsField,
  managed: z.boolean(),
  applicationId: z.string().nullable(),
  profile: z.string().nullable(),
  orphaned: z.boolean(),
  containers: z.array(
    named("DockerPlatformVolumeContainerDto", {
      id: z.string(),
      name: z.string(),
    }),
  ),
  size: volumeSizeSchema,
});
export type DockerVolume = z.output<typeof dockerVolumeSchema>;

export const dockerVolumeDetailsSchema = named(
  "DockerPlatformVolumeDetailsDto",
  {
    volume: dockerVolumeSchema,
    inspect: inspectField,
    relatedContainers: z.array(dockerListedContainerSchema),
  },
);
export type DockerVolumeDetails = z.output<typeof dockerVolumeDetailsSchema>;

export const measureVolumeSizesSchema = request("MeasureVolumeSizesDto", {
  volumeNames: z
    .array(z.string().min(1).max(255))
    .min(1)
    .max(1_000)
    .optional()
    .meta({
      description: "Volumes to measure. Leave out to measure every volume.",
    }),
});
export type MeasureVolumeSizes = z.output<typeof measureVolumeSizesSchema>;

export const dockerVolumeSizeRefreshSchema = named(
  "DockerVolumeSizeRefreshResponseDto",
  {
    queued: z.literal(true),
    volumeCount: z.number().meta({
      description:
        "Existing volumes added to the measurement; volumes that no longer exist are left out.",
    }),
  },
);
export type DockerVolumeSizeRefresh = z.output<
  typeof dockerVolumeSizeRefreshSchema
>;

export const dockerVolumeSizeCancelSchema = named(
  "DockerVolumeSizeCancelResponseDto",
  {
    cancelled: z.boolean().meta({
      description: "False when no measurement was running.",
    }),
    volumeCount: z.number().meta({
      description:
        "Volumes waiting or being measured when it stopped. They keep their last sizes.",
    }),
  },
);
export type DockerVolumeSizeCancel = z.output<
  typeof dockerVolumeSizeCancelSchema
>;

/** A container, image, network or volume that was removed. */
export const dockerRemovalSchema = named("DockerPlatformRemovalResponseDto", {
  id: z.string(),
  removed: z.boolean(),
});
export type DockerRemoval = z.output<typeof dockerRemovalSchema>;

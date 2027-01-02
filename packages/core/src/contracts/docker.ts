import { z } from "zod";
import {
  runtimeImageGmsModes,
  runtimeImageKinds,
  runtimeImageSignatureSpoofingStates,
  type RuntimeImageMetadataSource,
} from "../android/redroid-runtime";
import {
  containerMountTypes,
  containerNamePattern,
  environmentNamePattern,
  isMountSource,
  maxEnvironmentValueLength,
  maxNetworkAliases,
  minContainerMemoryBytes,
  minContainerNanoCpus,
  mountTargetPattern,
  networkAliasPattern,
  portProtocols,
  restartPolicyNames,
} from "./docker-values";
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

const maybeCount = z.number().nullable();

export const dockerEngineSchema = named("DockerEngineDto", {
  hostname: z.string(),
  serverVersion: z.string().nullable(),
  operatingSystem: z.string().nullable(),
  architecture: z.string().nullable(),
  kernelVersion: z.string().nullable(),
  cpus: maybeCount,
  memoryBytes: maybeCount,
  dataRoot: z.string().nullable(),
  storageDriver: z.string().nullable(),
  details: named("DockerEngineDetailsDto", {
    containers: named("DockerEngineContainersDto", {
      total: maybeCount,
      running: maybeCount,
      paused: maybeCount,
      stopped: maybeCount,
    }),
    images: maybeCount,
    loggingDriver: z.string().nullable(),
    cgroupDriver: z.string().nullable(),
    cgroupVersion: z.string().nullable(),
    defaultRuntime: z.string().nullable(),
    runtimes: z.array(z.string()),
    liveRestore: z.boolean().nullable().meta({
      description: "Whether containers keep running while the engine restarts.",
    }),
    securityOptions: z.array(z.string()),
    registryMirrors: z.array(z.string()),
    insecureRegistries: z.array(z.string()),
    usesProxy: z.boolean(),
    warnings: z.array(z.string()).meta({
      description: "What the engine itself warns about.",
    }),
  })
    .nullable()
    .meta({ description: "Null when the agent is too old to send it." }),
});
export type DockerEngine = z.output<typeof dockerEngineSchema>;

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

const imageUpdateFields = {
  update: z.enum(["available", "current", "failed", "local"]).nullable().meta({
    description:
      "What the registry last said about the names of the image. `available` when one of them has a newer image there, `failed` when no registry answered for one yet, `current` when all are up to date, `local` when no name came from a registry, and null when a name was not checked or the image has none.",
  }),
  updateReference: z.string().nullable().meta({
    description:
      "The name that `update` is about, which a pull should fetch. Null for `local` and for an image without a name.",
  }),
  updateCheckedAt: isoDateTimeField.nullable().meta({
    description:
      "When the registry said so, or when it did not answer for `failed`. A later read that fails changes neither this nor the state.",
  }),
};

export const dockerContainerRowSchema = named("DockerPlatformContainerRowDto", {
  ...dockerListedContainerSchema.shape,
  ...imageUpdateFields,
  update: imageUpdateFields.update.meta({
    description:
      "Whether the name of its image has a newer one, on the host or in the registry when it was last asked. `failed` when the registry did not answer yet, `local` when the image did not come from one, and null when nobody asked or nothing can be asked.",
  }),
  updateReference: imageUpdateFields.updateReference.meta({
    description:
      "The name of its image, which a pull should fetch. Null for `local`, for a container that names one exact image, and for a machine or service of Rebroid.",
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

const updateCheckFields = {
  checked: z.number().meta({
    description:
      "How many image names were checked, with those whose answer was still new and those that failed.",
  }),
  failed: z.number().meta({
    description: "How many image names no registry answered for.",
  }),
  notReached: z.number().meta({
    description:
      "How many image names were left when the time of the check was over. The next check goes on with them.",
  }),
};

export const containerUpdateCheckSchema = named(
  "DockerContainerUpdateCheckDto",
  {
    ...updateCheckFields,
    available: z.number().meta({
      description: "How many containers have a newer image.",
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

// Editing and copying a container

const portField = z.int().min(1).max(65_535);

/**
 * What is different about a container that takes the place of another one, or
 * that is a copy of it. What is left out stays as it is.
 */
export const containerChangesSchema = request("ContainerChangesDto", {
  env: request("ContainerEnvironmentChangesDto", {
    set: z.record(
      z.string().regex(environmentNamePattern),
      z
        .string()
        .max(maxEnvironmentValueLength)
        .refine((value) => !value.includes("\0")),
    ),
    remove: z.array(z.string().regex(environmentNamePattern)).max(1_000).meta({
      description:
        "Variables to take away. One that replaces a value of the image goes back to that value, and one that only the image sets is refused.",
    }),
  }).optional(),
  ports: z
    .array(
      request("ContainerPortInputDto", {
        containerPort: portField,
        protocol: z.enum(portProtocols),
        hostIp: z.union([z.ipv4(), z.ipv6()]).nullable().meta({
          description: "Null for all addresses of the host.",
        }),
        hostPort: portField.nullable().meta({
          description: "Null lets Docker choose a free one.",
        }),
      }),
    )
    .max(1_000)
    .optional()
    .meta({
      description:
        "All published ports, except those that `keptPorts` of the settings names. They stay.",
    }),
  mounts: z
    .array(
      request("ContainerMountInputDto", {
        type: z.enum(containerMountTypes),
        source: z.string().max(4_096).nullable().meta({
          description:
            "A path of the host for `bind`, the name of a volume for `volume`, and null for `tmpfs`. A volume without a name is null too: an edit keeps the one it has at this target, and a copy starts with an empty one.",
        }),
        target: z.string().max(4_096).regex(mountTargetPattern),
        readOnly: z.boolean(),
      }).refine(({ type, source }) => isMountSource(type, source), {
        path: ["source"],
      }),
    )
    .max(1_000)
    .optional()
    .meta({
      description:
        "All mounts, except those that `keptMounts` of the settings names. They stay.",
    }),
  limits: request("ContainerLimitsInputDto", {
    memoryBytes: z.int().min(minContainerMemoryBytes).nullable(),
    nanoCpus: z.int().min(minContainerNanoCpus).nullable().meta({
      description: "Billionths of a CPU.",
    }),
  })
    .optional()
    .meta({ description: "Null takes a limit away." }),
  restartPolicy: request("ContainerRestartPolicyInputDto", {
    name: z.enum(restartPolicyNames),
    maximumRetries: z.int().min(0).max(1_000_000).meta({
      description: "Counts only for `on-failure`, where 0 means no end.",
    }),
  }).optional(),
});
export type ContainerChanges = z.output<typeof containerChangesSchema>;
export type ContainerPortInput = NonNullable<ContainerChanges["ports"]>[number];
export type ContainerMountInput = NonNullable<
  ContainerChanges["mounts"]
>[number];

const acceptNewImageField = z.boolean().meta({
  description:
    "Whether the container may get the image that has the name of its own now. Without it, such a change is refused.",
});

const containerEditFields = {
  changes: containerChangesSchema,
  acceptNewImage: acceptNewImageField,
};
export const startContainerEditSchema = request("StartContainerEditDto", {
  containerId: z.string().min(1).max(255),
  ...containerEditFields,
});
export type StartContainerEdit = z.output<typeof startContainerEditSchema>;

export const copyContainerSchema = request("CopyContainerDto", {
  name: z.string().trim().regex(containerNamePattern),
  start: z.boolean(),
  ...containerEditFields,
});
export type CopyContainer = z.output<typeof copyContainerSchema>;

/** What a copy does not take from its original. */
const copyOmissionKinds = [
  "network",
  "address",
  "mac-address",
  "alias",
  "hostname",
  "volume",
  "compose-project",
] as const;

export const containerCopySchema = named("DockerContainerCopyDto", {
  id: z.string(),
  leftOut: z
    .array(
      named("DockerContainerCopyOmissionDto", {
        kind: openEnum(copyOmissionKinds),
        value: z.string(),
        network: z.string().nullable().meta({
          description: "The network of an address or alias.",
        }),
      }),
    )
    .meta({
      description:
        "What the copy did not take over. `network` is one that Rebroid manages or that is gone, and `volume` a target whose volume has no name, so the copy has an empty one there.",
    }),
});
export type ContainerCopy = z.output<typeof containerCopySchema>;

const containerSettingValuesSchema = named("DockerContainerSettingValuesDto", {
  name: z.string(),
  running: z.boolean(),
  composeProject: z.string().nullable().meta({
    description:
      "Set for a container of Docker Compose, which does not know of an edit and may undo it.",
  }),
  image: named("DockerContainerSettingsImageDto", {
    reference: z.string(),
    hasMoved: z.boolean().meta({
      description:
        "The name belongs to another image by now, which an edit or a copy would get.",
    }),
    ports: z.array(z.string()).meta({
      description: "Ports the image exposes, such as `80/tcp`.",
    }),
    labels: z.array(z.string()).meta({
      description: "Names of the labels that the image sets.",
    }),
    volumes: z.array(z.string()).meta({
      description:
        "Targets where the image wants a volume. Their mount can be changed and not removed.",
    }),
  }),
  env: z.array(
    named("DockerContainerVariableDto", {
      name: z.string(),
      value: z.string(),
      imageValue: z.string().nullable().meta({
        description:
          "What the image sets. Such a variable can be changed and not removed. Null when only the container has it.",
      }),
    }),
  ),
  ports: z.array(
    named("DockerContainerPortSettingDto", {
      containerPort: z.number(),
      protocol: openEnum(portProtocols),
      hostIp: z.string().nullable(),
      hostPort: z.number().nullable(),
    }),
  ),
  keptPorts: z.array(z.string()).meta({
    description:
      "Published ranges, which cannot be changed here and stay as they are.",
  }),
  publishesAllPorts: z.boolean().meta({
    description: "Every exposed port also gets a free port of the host.",
  }),
  portsRefusal: z.string().nullable().meta({
    description: "Why the container can publish no ports.",
  }),
  mounts: z.array(
    named("DockerContainerMountSettingDto", {
      type: openEnum(containerMountTypes),
      source: z.string().nullable().meta({
        description: "Null for `tmpfs` and for a volume without a name.",
      }),
      target: z.string(),
      readOnly: z.boolean(),
    }),
  ),
  keptMounts: z.array(z.string()).meta({
    description:
      "Targets of mounts of other types, which cannot be changed here and stay as they are.",
  }),
  mountsRefusal: z.string().nullable().meta({
    description: "Why the mounts cannot be changed.",
  }),
  limits: named("DockerContainerLimitsDto", {
    memoryBytes: z.number().nullable(),
    nanoCpus: z.number().nullable(),
  }),
  restartPolicy: named("DockerContainerRestartPolicyDto", {
    name: openEnum(restartPolicyNames),
    maximumRetries: z.number(),
  }),
  host: named("DockerContainerHostSizeDto", {
    cpus: z.number().nullable(),
    memoryBytes: z.number().nullable(),
  }),
});

export const containerSettingsSchema = named("DockerContainerSettingsDto", {
  editRefusal: z.string().nullable().meta({
    description: "Why the container cannot be edited now.",
  }),
  copyRefusal: z.string().nullable().meta({
    description: "Why the container cannot be copied now.",
  }),
  values: containerSettingValuesSchema.nullable().meta({
    description:
      "What an edit or a copy starts from. Null when neither is possible.",
  }),
});
export type ContainerSettings = z.output<typeof containerSettingsSchema>;
export type ContainerSettingValues = NonNullable<ContainerSettings["values"]>;

export const workflowContainerSchema = named("WorkflowContainerDto", {
  id: z.string(),
  name: z.string(),
  image: z.string(),
  composeProject: z.string().nullable(),
  hostId: z.string(),
  hostName: z.string().nullable().meta({
    description: "Null on Rebroid's own host.",
  }),
});
export const workflowContainersSchema = named("WorkflowContainersDto", {
  containers: z.array(workflowContainerSchema),
  failure: z.string().nullable().meta({
    description:
      "Why the containers of Rebroid's own host are missing. Null when they are not.",
  }),
});
export type WorkflowContainers = z.output<typeof workflowContainersSchema>;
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
    ...imageUpdateFields,
    applications: z.array(imageApplicationSchema).meta({
      description:
        "Devices configured to run this image, including devices whose container is removed.",
    }),
  },
);
export type DockerInventoryImage = z.output<typeof dockerInventoryImageSchema>;
export type DockerImageUpdateState = Pick<
  DockerInventoryImage,
  keyof typeof imageUpdateFields
>;

export const imageUpdateCheckSchema = named("DockerImageUpdateCheckDto", {
  ...updateCheckFields,
  available: z.number().meta({
    description: "How many images have a newer version.",
  }),
});
export type ImageUpdateCheck = z.output<typeof imageUpdateCheckSchema>;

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

export const connectNetworkContainerSchema = request(
  "ConnectNetworkContainerDto",
  {
    containerId: z.string().min(1).max(255),
    ipv4Address: z.ipv4().optional().meta({
      description:
        "A fixed address inside an IPv4 subnet of the network. Left out, Docker chooses one.",
    }),
    ipv6Address: z.ipv6().optional().meta({
      description:
        "A fixed address inside an IPv6 subnet of the network. Left out, Docker chooses one when the network has IPv6.",
    }),
    aliases: z
      .array(z.string().regex(networkAliasPattern))
      .max(maxNetworkAliases)
      .optional()
      .meta({
        description:
          "Other names under which containers on this network find it. The default bridge has none.",
      }),
  },
);
export type ConnectNetworkContainer = z.output<
  typeof connectNetworkContainerSchema
>;

export const dockerNetworkConnectSchema = named(
  "DockerPlatformNetworkConnectResponseDto",
  { networkId: z.string(), containerId: z.string(), connected: z.boolean() },
);
export type DockerNetworkConnect = z.output<typeof dockerNetworkConnectSchema>;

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

import { z } from "zod";
import {
  managedAndroidDeviceKind,
  managedAndroidDeviceOperations,
} from "../android/android-device";
import {
  androidApplicationResourceLimits,
  runtimeImageKinds,
} from "../android/redroid-runtime";
import { viewerTransports } from "../android/viewer-control";
import {
  containerImageField,
  displayNameField,
  egressGatewayIdField,
  isoDateTimeField,
  networkPolicyFields,
  queryList,
  uploadedApkIdField,
} from "./fields";
import { named, openEnum, request } from "./schema";
import { androidRenderingSettingsSchema } from "./settings-forms";
import { egressRouteSchema, networkPolicyResultSchema } from "./shared-answers";

/** The requests and answers of managed Android devices: catalogue, configuration, lifecycle and network. */

export const deviceStatuses = [
  "provisioning",
  "running",
  "stopped",
  "error",
  "removing",
  "removed",
] as const;

const lifecycleStages = [
  "queued",
  "image_checking",
  "image_pulling",
  "volume_creating",
  "network_creating",
  "orchestrator_network_connecting",
  "container_creating",
  "container_starting",
  "android_booting",
  "apk_installing",
  "ready",
  "stopping",
  "stopped",
  "removing",
  "removed",
  "error",
] as const;

const profileModeSchema = z.enum(["persistent", "temporary"]);

// Answers

const deviceFields = {
  kind: z.literal(managedAndroidDeviceKind),
  operations: z.array(openEnum(managedAndroidDeviceOperations)).meta({
    description:
      "Operations offered by the provider. Account permissions, feature flags, and runtime readiness are checked separately.",
  }),
  id: z.string(),
  name: z.string(),
  ownerUserId: z.string().nullable(),
};

const egressRouteField = egressRouteSchema.nullable().optional().meta({
  description:
    "The egress gateway the device reaches the internet through, with its state. Null is Direct.",
});

const statusDetailSchema = named("AndroidApplicationStatusDetail", {
  code: openEnum([...lifecycleStages, "stopped_recreate_required", "unknown"]),
  title: z.string(),
  description: z.string().nullable(),
  tone: z.enum(["neutral", "progress", "success", "warning", "error"]),
});
export type AndroidDeviceStatusDetail = z.output<typeof statusDetailSchema>;

const imagePullProgressSchema = named("AndroidImagePullProgress", {
  status: z.string().meta({ example: "Downloading" }),
  current: z.string().meta({ example: "120.5 MB" }),
  total: z.string().meta({ example: "512 MB" }),
  layerId: z.string().nullable().meta({ example: "sha256:abc123" }),
  percent: z.number().meta({ example: 23.5 }),
});
export type AndroidImagePullProgress = z.output<typeof imagePullProgressSchema>;

const failureCauseFields = {
  code: openEnum([
    "container_command_failed",
    "container_exited",
    "container_oom_killed",
    "container_missing",
    "startup_command_finished",
    "container_engine_unavailable",
    "operation_timed_out",
    "lifecycle_interrupted",
    "cleanup_failed",
    "runtime_image_missing",
    "unknown",
  ]),
  operation: openEnum([
    "provision",
    "start",
    "install_apk",
    "stop",
    "remove",
    "recreate",
    "runtime",
  ]),
  technical: z.string().nullable().meta({
    description: "Raw engine or runtime detail. Diagnose access only.",
  }),
  occurredAt: isoDateTimeField,
};

const failureSchema = named("AndroidApplicationFailure", {
  ...failureCauseFields,
  stage: openEnum(lifecycleStages).nullable().meta({
    description: "The lifecycle stage the operation had reached.",
  }),
  retryable: z.boolean().meta({
    description: "Whether repeating the operation can succeed unchanged.",
  }),
  exitCode: z.number().nullable(),
  cause: named("AndroidApplicationFailureCause", failureCauseFields).nullable(),
});
export type AndroidDeviceFailure = z.output<typeof failureSchema>;

const detailStateFields = {
  status: named("AndroidApplicationStatusResponseDto", {
    currentStatus: openEnum(deviceStatuses),
    lifecycleStage: openEnum(lifecycleStages),
    message: z.string().nullable(),
    detail: statusDetailSchema.nullable(),
    progress: imagePullProgressSchema.nullable(),
    recreateRequired: z.boolean(),
    lastScrcpyActivityAt: isoDateTimeField.nullable(),
    lastStartedAt: isoDateTimeField.nullable(),
    lastStoppedAt: isoDateTimeField.nullable(),
    provisioningStartedAt: isoDateTimeField.nullable(),
    provisioningCompletedAt: isoDateTimeField.nullable(),
  }),
  errors: named("AndroidApplicationErrorResponseDto", {
    failure: failureSchema.nullable(),
  }),
  updatedAt: isoDateTimeField,
};

export const androidDeviceDetailStateSchema = named(
  "AndroidApplicationDetailStateDto",
  detailStateFields,
);
export type AndroidDeviceDetailState = z.output<
  typeof androidDeviceDetailStateSchema
>;

const storedPolicyFields = {
  enabled: z.boolean(),
  allowCidrs: z.array(z.string()),
  allowInternet: z.boolean().meta({
    description:
      "Public internet destinations are also allowed while local networks stay blocked.",
  }),
};

export const androidDeviceSchema = named("AndroidApplicationResponseDto", {
  ...deviceFields,
  ...detailStateFields,
  runtime: named("AndroidApplicationRuntimeDto", {
    image: z.string(),
    kind: openEnum(runtimeImageKinds),
    containerName: z.string(),
    containerId: z.string().nullable(),
    appliedRendering: androidRenderingSettingsSchema.nullable().optional(),
    containerArgs: z.string().nullable(),
    adbPort: z.int(),
    scrcpyTransport: z.enum(viewerTransports),
    inactivityTimeoutSeconds: z.int(),
    resources: named("AndroidApplicationRuntimeResourcesDto", {
      memoryLimitMb: z.number().nullable(),
      cpuLimitCpus: z.number().nullable(),
    }),
  }),
  storage: named("AndroidApplicationStorageDto", {
    volumeName: z.string(),
    profileMode: profileModeSchema,
    profileName: z.string().nullable(),
    savedProfiles: z.array(
      named("AndroidApplicationSavedProfileDto", {
        mode: profileModeSchema,
        name: z.string(),
      }),
    ),
  }),
  network: named("AndroidApplicationNetworkDto", {
    networkName: z.string(),
    policy: named("AndroidApplicationNetworkPolicyDto", {
      ...storedPolicyFields,
      result: networkPolicyResultSchema.nullable(),
      appliedAt: isoDateTimeField.nullable(),
    }),
  }),
  apk: named("AndroidApplicationApkDto", {
    filePath: z.string().nullable(),
    originalName: z.string().nullable(),
    packageName: z.string().nullable(),
    uploadedApkId: z.string().nullable(),
  }),
  egressRoute: egressRouteField,
  createdAt: isoDateTimeField,
  detailRevision: z.string().optional().meta({
    description: "Revision of stored app detail, excluding viewer activity.",
  }),
});
export type AndroidDevice = z.output<typeof androidDeviceSchema>;

export const androidDeviceDetailRefreshSchema = named(
  "AndroidApplicationDetailRefreshDto",
  {
    ownerUserId: z.string().nullable(),
    state: androidDeviceDetailStateSchema.nullable(),
    app: androidDeviceSchema.nullable(),
  },
);
export type AndroidDeviceDetailRefresh = z.output<
  typeof androidDeviceDetailRefreshSchema
>;

export const androidDeviceSummarySchema = named(
  "AndroidApplicationSummaryResponseDto",
  {
    ...deviceFields,
    currentStatus: openEnum(deviceStatuses),
    lifecycleStage: openEnum(lifecycleStages),
    detail: statusDetailSchema.nullable(),
    apkPackageName: z.string().nullable(),
    egressRoute: egressRouteField,
  },
);
export type AndroidDeviceSummary = z.output<typeof androidDeviceSummarySchema>;

const navigationRowFields = {
  ...deviceFields,
  status: openEnum(deviceStatuses),
  lifecycleStage: openEnum(lifecycleStages),
  displaySize: named("AndroidApplicationDisplaySizeDto", {
    width: z.number(),
    height: z.number(),
  })
    .nullable()
    .meta({
      description:
        "Configured screen size, so previews keep the device shape before it has run. Null when the image decides it.",
    }),
};

export const androidDeviceNavigationRowSchema = named(
  "AndroidApplicationNavigationRowDto",
  navigationRowFields,
);
export type AndroidDeviceNavigationRow = z.output<
  typeof androidDeviceNavigationRowSchema
>;

export const androidDeviceGalleryRowSchema = named(
  "AndroidApplicationGalleryRowDto",
  {
    ...navigationRowFields,
    containerImage: z.string(),
    apkPackageName: z.string().nullable(),
    apkLabel: z.string().nullable().optional(),
    updatedAt: isoDateTimeField,
    egressRoute: egressRouteField,
  },
);
export type AndroidDeviceGalleryRow = z.output<
  typeof androidDeviceGalleryRowSchema
>;

export const androidDeviceCommandResultSchema = named(
  "ApplicationCommandResultDto",
  {
    id: z.string(),
    name: z.string(),
    status: openEnum(deviceStatuses),
    lifecycleStage: openEnum(lifecycleStages),
    message: z.string().nullable(),
    networkPolicy: named("ApplicationCommandNetworkPolicyDto", {
      ...storedPolicyFields,
      status: z.string().nullable(),
      message: z.string().nullable(),
      appliedAt: isoDateTimeField.nullable(),
    }).optional(),
    profile: named("ApplicationCommandProfileDto", {
      mode: profileModeSchema,
      name: z.string().nullable(),
    }).optional(),
    apk: named("ApplicationCommandApkDto", {
      uploadedApkId: z.string().nullable(),
      packageName: z.string().nullable(),
      originalName: z.string().nullable(),
    }).optional(),
  },
);
export type AndroidDeviceCommandResult = z.output<
  typeof androidDeviceCommandResultSchema
>;

export const androidDeviceRemovalSchema = named(
  "DeleteAndroidApplicationResponseDto",
  {
    id: z.string(),
    deleted: z.boolean().meta({ example: false }),
    cleanupQueued: z.boolean().meta({ example: true }),
    removedData: z.boolean().meta({ example: true }),
  },
);
export type AndroidDeviceRemoval = z.output<typeof androidDeviceRemovalSchema>;

export const androidDeviceEgressRouteSchema = named("DeviceEgressRouteDto", {
  egressRoute: egressRouteSchema.nullable().meta({
    description: "The route now in effect. Null is Direct.",
  }),
  networkPolicy: networkPolicyResultSchema.nullable(),
});
export type AndroidDeviceEgressRoute = z.output<
  typeof androidDeviceEgressRouteSchema
>;

export const defaultImagePlayServicesSchema = named(
  "DefaultImagePlayServicesDto",
  { image: z.string(), includesGooglePlay: z.boolean().nullable() },
);
export type DefaultImagePlayServices = z.output<
  typeof defaultImagePlayServicesSchema
>;

export const hostGraphicsSchema = named("HostGraphicsDto", {
  devices: z.array(
    named("HostGraphicsDeviceDto", {
      path: z.string().meta({
        description: "The value of `androidRendering.renderDevice`.",
        example: "/dev/dri/renderD128",
      }),
      vendor: openEnum(["amd", "intel", "nvidia", "other"]),
      usable: z.boolean().meta({
        description:
          "False when Android cannot render on it, as with the proprietary NVIDIA driver.",
      }),
    }),
  ),
});
export type HostGraphics = z.output<typeof hostGraphicsSchema>;

export const networkPolicyReconciliationSchema = named(
  "NetworkPolicyReconciliationDto",
  {
    reconciled: z
      .int()
      .meta({ description: "How many managed devices were reconciled." }),
  },
);
export type NetworkPolicyReconciliation = z.output<
  typeof networkPolicyReconciliationSchema
>;

// Requests

const { memoryLimitMb, cpuLimitCpus } = androidApplicationResourceLimits;

const inactivityTimeoutField = z.int().min(-1).max(86_400).meta({
  description: "Use -1 to keep the session running until manually stopped.",
});

const memoryLimitField = z
  .int()
  .min(memoryLimitMb.min)
  .max(memoryLimitMb.max)
  .meta({ example: 2_048 });

const cpuLimitField = z
  .number()
  .min(cpuLimitCpus.min)
  .max(cpuLimitCpus.max)
  .meta({ example: 2 });

const containerArgsField = z.string().max(2_048).meta({
  description:
    "Optional command or arguments passed to the container as Docker Cmd. Use a long-running command if the image would otherwise exit immediately.",
  example: "sleep infinity",
});

const createFields = {
  name: displayNameField.meta({ example: "Signal Android" }),
  ownerUserId: z.string().optional().meta({
    description: "Owner user ID supplied by the trusted web service.",
    example: "user_123",
  }),
  containerImage: containerImageField
    .optional()
    .meta({ example: "redroid/redroid:16.0.0-latest" }),
  inactivityTimeoutSeconds: inactivityTimeoutField.optional(),
  memoryLimitMb: memoryLimitField.optional(),
  cpuLimitCpus: cpuLimitField.optional(),
  containerArgs: containerArgsField.optional(),
  uploadedApkId: uploadedApkIdField.optional().meta({
    description:
      "Previously uploaded APK id to install into this Android application.",
  }),
  ...networkPolicyFields,
  networkPolicyEnabled: networkPolicyFields.networkPolicyEnabled.meta({
    description:
      "Whether app outbound traffic is restricted to API/default destinations plus the explicit allowlist. Defaults to true.",
  }),
  egressGatewayId: egressGatewayIdField.nullable().optional().meta({
    description:
      "Egress gateway to route the device through from its first start. Omitted or null is Direct. The web service checks the egress gateway permissions.",
  }),
};

export const createAndroidDeviceSchema = request(
  "CreateAndroidApplicationDto",
  createFields,
);
export type CreateAndroidDevice = z.output<typeof createAndroidDeviceSchema>;

export const createManagedAndroidDeviceSchema = request(
  "CreateManagedAndroidDeviceDto",
  { ...createFields, kind: z.literal(managedAndroidDeviceKind) },
);
export type CreateManagedAndroidDevice = z.output<
  typeof createManagedAndroidDeviceSchema
>;

export const updateAndroidDeviceSchema = request(
  "UpdateAndroidApplicationDto",
  {
    name: createFields.name.optional(),
    containerImage: containerImageField.optional().meta({
      description:
        "Runtime image for the next start. A change recreates the container and keeps profile data.",
      example: "redroid/redroid:16.0.0-latest",
    }),
    inactivityTimeoutSeconds: inactivityTimeoutField.optional(),
    memoryLimitMb: memoryLimitField.nullable().optional(),
    cpuLimitCpus: cpuLimitField.nullable().optional(),
    containerArgs: containerArgsField.nullable().optional(),
  },
);
export type UpdateAndroidDevice = z.output<typeof updateAndroidDeviceSchema>;

export const cloneAndroidDeviceSchema = request("CloneAndroidApplicationDto", {
  ownerUserId: z.string().optional().meta({
    description: "Owner user id for the cloned application.",
    example: "admin",
  }),
  name: displayNameField.optional().meta({
    description:
      "Display name for the cloned application. Defaults to the source app name.",
    example: "Signal Android",
  }),
});
export type CloneAndroidDevice = z.output<typeof cloneAndroidDeviceSchema>;

const profileNameField = z.string().min(1).max(64);

export const startAndroidDeviceSchema = request("StartAndroidApplicationDto", {
  profileMode: profileModeSchema.optional().meta({
    description:
      "Runtime profile mode to use for this start. Persistent uses a named volume; temporary does not.",
    default: "persistent",
  }),
  profileName: profileNameField.optional().meta({ example: "default" }),
});
export type StartAndroidDevice = z.output<typeof startAndroidDeviceSchema>;

export const stopAndroidDeviceSchema = request("StopAndroidApplicationDto", {
  restart: z.boolean().optional().meta({
    description:
      "The caller starts the device again afterwards. The stop is then refused when a start would be, for lack of disk space.",
  }),
});
export type StopAndroidDevice = z.output<typeof stopAndroidDeviceSchema>;

export const switchAndroidDeviceProfileSchema = request(
  "SwitchApplicationProfileDto",
  {
    profileMode: profileModeSchema.optional().meta({ default: "persistent" }),
    profileName: profileNameField.optional().meta({ example: "work" }),
  },
);
export type SwitchAndroidDeviceProfile = z.output<
  typeof switchAndroidDeviceProfileSchema
>;

export const updateAndroidDeviceApkSchema = request(
  "UpdateAndroidApplicationApkDto",
  { uploadedApkId: uploadedApkIdField },
);
export type UpdateAndroidDeviceApk = z.output<
  typeof updateAndroidDeviceApkSchema
>;

export const updateAndroidDeviceNetworkPolicySchema = request(
  "UpdateNetworkPolicyDto",
  networkPolicyFields,
);
export type UpdateAndroidDeviceNetworkPolicy = z.output<
  typeof updateAndroidDeviceNetworkPolicySchema
>;

export const updateAndroidDeviceEgressRouteSchema = request(
  "UpdateEgressRouteDto",
  {
    gatewayId: egressGatewayIdField.nullable().meta({
      description:
        "The egress gateway to route the device through, or null for Direct.",
    }),
  },
);
export type UpdateAndroidDeviceEgressRoute = z.output<
  typeof updateAndroidDeviceEgressRouteSchema
>;

const ownerFilter = {
  ownerUserId: z.string().optional().meta({ example: "user_123" }),
};

export const listAndroidDevicesQuerySchema = z.strictObject(ownerFilter);
export type ListAndroidDevicesQuery = z.output<
  typeof listAndroidDevicesQuerySchema
>;

export const listAndroidDeviceSummariesQuerySchema = z.strictObject({
  ...ownerFilter,
  applicationIds: queryList(z.string().min(1).max(128), {
    min: 1,
    max: 5,
  }).optional(),
  includeRunning: z.literal("true").optional().meta({
    description: "Include running applications alongside any requested IDs.",
  }),
});
export type ListAndroidDeviceSummariesQuery = z.output<
  typeof listAndroidDeviceSummariesQuerySchema
>;

export const listAndroidDeviceNavigationSchema = request(
  "ListAndroidApplicationNavigationDto",
  {
    ...ownerFilter,
    applicationIds: z.array(z.uuid()).max(5),
    includeRunning: z.boolean(),
    excludeIds: z.array(z.uuid()).max(512).optional(),
    runningLimit: z.int().min(1).max(5).optional(),
    locale: z
      .string()
      .regex(/^[a-z]{2,8}(?:-[a-z0-9]{1,8}){0,5}$/i)
      .optional()
      .meta({ description: "Locale for the natural name ordering." }),
  },
);
export type ListAndroidDeviceNavigation = z.output<
  typeof listAndroidDeviceNavigationSchema
>;

export const removeAndroidDeviceQuerySchema = z.strictObject({
  // Any value but true keeps the data. Without one it is removed.
  removeData: z
    .preprocess((value) => value === true || value === "true", z.boolean())
    .default(true)
    .meta({
      description:
        "When true, remove the persisted Docker volume too. Defaults to true.",
    }),
});
export type RemoveAndroidDeviceQuery = z.output<
  typeof removeAndroidDeviceQuerySchema
>;

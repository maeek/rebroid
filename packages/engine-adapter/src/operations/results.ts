import { schemaOf } from '@rebroid/agent-protocol';
import {
  containerCopySchema,
  containerSettingsSchema,
  type ContainerCopy,
  type ContainerSettings,
} from '@rebroid/core/contracts/docker';
import { z } from 'zod';
import {
  containerUpdatePhases,
  imagePullPhases,
  type ContainerChangeTarget,
  type ContainerCommandOutput,
  type EngineContainerUpdate,
  type EngineImagePull,
  type EngineInfo,
  type EngineSecurity,
  type EngineInspect,
  type NetworkMembership,
  type VolumeSizeResult,
} from '../contracts/engine-ports';
import type {
  ContainerProcesses,
  ContainerResourceUsage,
  RunningContainerUsage,
  InventoryVolume,
  PlatformContainer,
  PlatformImage,
  PlatformNetwork,
} from '../contracts/platform';

// What the orchestrator accepts from an agent. Unknown properties are dropped,
// so a newer agent may send more. The link limits the size of a whole answer.

const text = z.string();
const maybeText = text.nullable();
const number = z.number();
const maybeNumber = number.nullable();
const flag = z.boolean();
const texts = z.array(text);
const labels = z.record(text, text);

/** The answer of an operation that has none. */
export const nothing = z.void();

const inspect = schemaOf<EngineInspect>()(z.record(text, z.unknown()));

export const container = schemaOf<PlatformContainer>()(
  z.object({
    id: text,
    shortId: text,
    names: texts,
    image: text,
    imageId: text,
    command: text,
    createdAt: text,
    state: text,
    status: text,
    labels,
    managed: flag,
    orphaned: flag,
    kind: maybeText,
    applicationId: maybeText,
    component: maybeText,
    ports: z.array(
      z.object({
        privatePort: number,
        publicPort: maybeNumber,
        type: text,
        ip: maybeText,
      }),
    ),
    networks: texts,
  }),
);
export const containerDetails = z.object({ container, inspect });
export const containerSummary = z.object({ container, startedAt: maybeText });

export const changeTarget = schemaOf<ContainerChangeTarget>()(
  z.object({
    id: text,
    kind: maybeText,
    applicationId: maybeText,
    refusal: maybeText,
  }),
);

const usageShape = {
  cpuUsagePercent: number,
  memoryUsageBytes: number,
  memoryLimitBytes: maybeNumber,
  networkRxBytes: number,
  networkTxBytes: number,
  collectedAt: text,
};
export const containerStats = schemaOf<ContainerResourceUsage>()(
  z.object(usageShape),
);
export const runningContainerUsage = schemaOf<RunningContainerUsage>()(
  z.object({
    ...usageShape,
    id: text,
    blockReadBytes: number,
    blockWrittenBytes: number,
  }),
);

export const containerProcesses = schemaOf<ContainerProcesses>()(
  z.object({ titles: texts, processes: z.array(texts) }),
);

export const image = schemaOf<PlatformImage>()(
  z.object({
    id: text,
    shortId: text,
    repoTags: texts,
    repoDigests: texts,
    sizeBytes: number,
    sharedSizeBytes: number,
    virtualSizeBytes: number,
    createdAt: text,
    labels,
    managed: flag,
    containers: number,
  }),
);
export const imageDetails = z.object({ image, inspect });

export const startedPull = z.object({ id: text });
export const digest = text.regex(/^[a-z0-9]+:[0-9a-f]{32,128}$/);

export const startedUpdate = z.object({ id: text });

export const containerUpdate = schemaOf<EngineContainerUpdate>()(
  z.object({
    id: text,
    containerId: text,
    name: text,
    image: text,
    phase: z.enum(containerUpdatePhases),
    message: maybeText,
  }),
);

export const containerSettings = schemaOf<ContainerSettings>()(
  containerSettingsSchema,
);
export const containerCopied = schemaOf<ContainerCopy>()(containerCopySchema);

export const imagePull = schemaOf<EngineImagePull>()(
  z.object({
    id: text,
    image: text,
    phase: z.enum(imagePullPhases),
    message: maybeText,
  }),
);

export const network = schemaOf<PlatformNetwork>()(
  z.object({
    id: text,
    shortId: text,
    name: text,
    driver: text,
    scope: text,
    createdAt: maybeText,
    internal: flag,
    attachable: flag,
    ingress: flag,
    labels,
    managed: flag,
    containers: texts,
    subnets: texts,
    gateways: texts,
  }),
);
export const networkDetails = z.object({ network, inspect });
export const networkMembership = schemaOf<NetworkMembership>()(
  z.object({ networkId: text, containerId: text }),
);

export const volume = schemaOf<InventoryVolume>()(
  z.object({
    name: text,
    driver: text,
    scope: text,
    createdAt: maybeText,
    labels,
    managed: flag,
    kind: maybeText,
    applicationId: maybeText,
    profile: maybeText,
    containers: z.array(z.object({ id: text, name: text })),
  }),
);
export const volumeDetails = z.object({ volume, inspect });
export const commandOutput = schemaOf<ContainerCommandOutput>()(
  z.object({
    exitCode: z.number(),
    stdout: text,
    stderr: text,
    outputTruncated: flag,
    outputIsText: flag,
  }),
);
export const closedShell = z.object({ exitCode: z.number().nullable() });
export const volumeSize = schemaOf<VolumeSizeResult>()(
  z.object({
    name: text,
    outcome: z.discriminatedUnion('status', [
      z.object({ status: z.literal('measured'), bytes: z.number() }),
      z.object({ status: z.literal('failed'), reason: text }),
      z.object({ status: z.literal('missing') }),
    ]),
  }),
);

export const engineInfo = schemaOf<EngineInfo>()(
  z.object({
    name: text,
    serverVersion: maybeText,
    operatingSystem: maybeText,
    architecture: maybeText,
    kernelVersion: maybeText,
    cpus: maybeNumber,
    memoryBytes: maybeNumber,
    dataRoot: maybeText.optional(),
    storageDriver: maybeText.optional(),
    details: z
      .object({
        containers: z.object({
          total: maybeNumber,
          running: maybeNumber,
          paused: maybeNumber,
          stopped: maybeNumber,
        }),
        images: maybeNumber,
        loggingDriver: maybeText,
        cgroupDriver: maybeText,
        cgroupVersion: maybeText,
        defaultRuntime: maybeText,
        runtimes: texts,
        liveRestore: flag.nullable(),
        securityOptions: texts,
        registryMirrors: texts,
        insecureRegistries: texts,
        usesProxy: flag,
        warnings: texts,
      })
      .optional(),
  }),
);

export const engineSecurity = schemaOf<EngineSecurity>()(
  z.object({
    securityOptions: texts,
    cgroupVersion: maybeText,
    kernelVersion: maybeText,
    kernel: z.object({
      release: text,
      unprivilegedBpfDisabled: maybeNumber,
      hypervisor: flag.nullable(),
    }),
  }),
);

export const buildCache = z
  .object({ count: z.number(), sizeBytes: z.number() })
  .nullable();
export const prunedBuildCache = z.object({ freedBytes: z.number() }).nullable();

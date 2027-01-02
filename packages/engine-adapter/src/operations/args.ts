import { schemaOf } from '@rebroid/agent-protocol';
import {
  containerChangesSchema,
  copyContainerSchema,
  type CopyContainer,
} from '@rebroid/core/contracts/docker';
import {
  maxCleanUpDays,
  maxNetworkAliases,
  containerUserPattern,
  maxContainerUserLength,
  networkAliasPattern,
} from '@rebroid/core/contracts/docker-values';
import { z } from 'zod';
import {
  maxMeasuredVolumes,
  type BuildCacheAge,
  type CommandRequest,
  type ContainerEdit,
  type ContainerLogRequest,
  type EngineRef,
  type NetworkConnection,
  type ShellRequest,
  type ShellSize,
} from '../contracts/engine-ports';

// What an agent accepts from the orchestrator. Dockerode puts ids and image
// names into the paths of its requests without encoding them. These patterns
// are all that keeps a caller from reaching other parts of the engine's API.
// The ports of the local engine check ids with them too.

/** Of a container, network, volume or pull: its id or its name. */
export const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/);
/** A new name of a container, as Docker allows one. */
export const containerName = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{1,127}$/);
/** Of an image: its id, or a name with a registry, tag or digest. */
export const imageReference = z
  .string()
  .regex(/^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_./:@-]{0,511}$/);

export const hostId = z.string().min(1).max(255);

export const ref = schemaOf<EngineRef>()(z.strictObject({ hostId, id }));
export const imageRef = schemaOf<EngineRef>()(
  z.strictObject({ hostId, id: imageReference }),
);

export const measuredVolumes = z.array(id).max(maxMeasuredVolumes);

const containerUser = z
  .string()
  .max(maxContainerUserLength)
  .regex(containerUserPattern);

const maxCommandBytes = 16 * 1024;
const withoutNul = z
  .string()
  .max(4_096)
  .refine((text) => !text.includes('\0'));

export const maxCommandMs = 3_600_000;
export const commandRequest = schemaOf<CommandRequest>()(
  z.strictObject({
    command: z
      .array(withoutNul)
      .min(1)
      .max(64)
      .refine(([program]) => program !== '')
      .refine((parts) => Buffer.byteLength(parts.join('')) <= maxCommandBytes),
    user: containerUser.nullable(),
    workingDirectory: withoutNul
      .refine((path) => path.startsWith('/'))
      .nullable(),
    timeoutMs: z.int().min(1).max(maxCommandMs),
  }),
);

export const shellId = z.uuid();
export const shellRequest = schemaOf<ShellRequest>()(
  z.strictObject({
    shellId,
    startedAt: z.iso.datetime({ offset: true }),
    user: containerUser.nullable(),
  }),
);
export const shellSize = schemaOf<ShellSize>()(
  z.strictObject({
    cols: z.int().min(2).max(500),
    rows: z.int().min(1).max(300),
  }),
);

export const removal = schemaOf<{ force: boolean }>()(
  z.strictObject({ force: z.boolean() }),
);

export const buildCacheAge = schemaOf<BuildCacheAge>()(
  z.strictObject({ days: z.number().int().min(0).max(maxCleanUpDays) }),
);

export const logRequest = schemaOf<ContainerLogRequest>()(
  z.strictObject({
    tail: z.number().int().min(1).max(10_000),
    sinceSeconds: z.number().int().min(1).max(31_536_000).nullable(),
  }),
);

export const networkConnection = schemaOf<NetworkConnection>()(
  z.strictObject({
    ipv4Address: z.ipv4().nullable(),
    ipv6Address: z.ipv6().nullable(),
    aliases: z
      .array(z.string().regex(networkAliasPattern))
      .max(maxNetworkAliases),
  }),
);

// Their names of volumes keep to the same characters as an id.

export const containerEdit = schemaOf<ContainerEdit>()(
  z.strictObject({
    changes: containerChangesSchema,
    acceptNewImage: z.boolean(),
  }),
);

export const containerCopy = schemaOf<CopyContainer>()(copyContainerSchema);

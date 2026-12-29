import { z } from "zod";
import { named, request } from "./schema";
import { engineUnavailableSchema } from "./shared-answers";
import { minimumFreeGbLimit, storagePlaceIds } from "./storage-values";

/** Where Rebroid and the machines it runs keep their data on Rebroid's own host. */

const bytes = z.number().nonnegative();

const storageSettingsShape = {
  minimumFreeGb: z
    .number()
    .int()
    .min(0)
    .max(minimumFreeGbLimit)
    .nullable()
    .meta({
      description:
        "Free space in GB that new work must leave on the server's disk. 0 never refuses work, and null goes by the size of the disk.",
    }),
};
export const updateStorageSettingsSchema = request(
  "UpdateStorageSettingsDto",
  storageSettingsShape,
);
export type StorageSettings = z.output<typeof updateStorageSettingsSchema>;

/**
 * What holds a folder of Rebroid:
 * - `volume`: a Docker volume;
 * - `folder`: a folder of the host that is mounted;
 * - `container`: only the container, which loses it when it is replaced;
 * - `server`: Rebroid runs outside a container, so the path is the host's;
 * - `unknown`: the engine did not say.
 */
export const storageHolderSchema = z.discriminatedUnion("type", [
  named("StorageVolumeDto", {
    type: z.literal("volume"),
    volume: z.string(),
    hostPath: z.string(),
  }),
  named("StorageFolderDto", {
    type: z.literal("folder"),
    hostPath: z.string(),
  }),
  named("StorageContainerDto", { type: z.literal("container") }),
  named("StorageServerDto", { type: z.literal("server") }),
  named("StorageUnknownDto", { type: z.literal("unknown") }),
]);
export type StorageHolder = z.output<typeof storageHolderSchema>;

export const storagePlaceSchema = named("StoragePlaceDto", {
  id: z.enum(storagePlaceIds),
  path: z.string().meta({ description: "Where Rebroid sees the folder." }),
  holder: storageHolderSchema,
  size: z.discriminatedUnion("state", [
    named("StorageSizeMeasuredDto", { state: z.literal("measured"), bytes }),
    named("StorageSizeMeasuringDto", { state: z.literal("measuring") }),
    named("StorageSizeFailedDto", { state: z.literal("failed") }),
  ]),
  diskId: z.string().nullable(),
});
export type StoragePlace = z.output<typeof storagePlaceSchema>;

export const storageDiskSchema = named("StorageDiskDto", {
  id: z.string(),
  freeBytes: bytes,
  totalBytes: bytes,
  minimumBytes: bytes.meta({
    description: "With less free space than this, new work is refused.",
  }),
});
export type StorageDisk = z.output<typeof storageDiskSchema>;

export const storageVolumeGroupSchema = named("StorageVolumeGroupDto", {
  kind: z.string().nullable().meta({
    description:
      "The kind of machine the volumes belong to, or null for those that belong to none.",
  }),
  count: z.number(),
  bytes: bytes.meta({
    description: "The last measured sizes together, without the unmeasured.",
  }),
  unmeasured: z.number(),
});
export type StorageVolumeGroup = z.output<typeof storageVolumeGroupSchema>;

export const storageStateSchema = named("StorageStateDto", {
  settings: named("StorageSettingsDto", storageSettingsShape),
  disks: z.array(storageDiskSchema),
  places: z.array(storagePlaceSchema),
  engine: named("StorageEngineDto", {
    dataRoot: z.string().nullable().meta({
      description: "The folder of the host where the engine keeps everything.",
    }),
    storageDriver: z.string().nullable(),
    volumes: z.array(storageVolumeGroupSchema).meta({
      description: "Without the volumes that hold Rebroid's own places.",
    }),
  }).nullable(),
  engineUnavailable: engineUnavailableSchema.optional(),
});
export type StorageState = z.output<typeof storageStateSchema>;

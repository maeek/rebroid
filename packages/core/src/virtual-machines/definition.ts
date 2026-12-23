import { z } from "zod";
import { named, request } from "../contracts/schema";
import { deviceFieldMaxLength, deviceKinds } from "./limits";

const revision = z.string().regex(/^[0-9a-f]{64}$/);

// ---------- requests ----------

/** The adapter says which fields a kind of device has and which values they take. */
const deviceFields = z.record(
  z.string().max(40),
  z
    .union([z.string().max(deviceFieldMaxLength), z.number(), z.boolean()])
    .nullable(),
);

export const updateMachineDefinitionSchema = request(
  "UpdateMachineDefinitionDto",
  {
    tuning: z.record(z.string().max(40), z.string().max(16_384)).optional(),
    expectedRevision: revision.meta({
      description: "The `revision` of the definition the change is based on.",
    }),
    domainXml: z.string().max(1_048_576).optional(),
    resources: request("MachineDefinitionResourcesInputDto", {
      vcpus: z.int().meta({ description: "From 1 to 512." }),
      memoryMiB: z.int().meta({ description: "From 16 to 4194304 MiB." }),
    }).optional(),
    devices: z
      .array(
        request("MachineDeviceOperationDto", {
          op: z.enum(["add", "update", "remove"]),
          id: z.string().max(100).optional().meta({
            description:
              "The id of the device to `update` or `remove`, as read. For `add`: a name for the draft that errors refer to (`new:<index>` without one).",
          }),
          kind: z.enum(deviceKinds).optional().meta({
            description: "The kind of the device to `add`.",
          }),
          fields: deviceFields.optional().meta({
            description:
              "Fields for disks, interfaces and graphics. Other kinds require XML. An `update` changes only the fields it names; an `add` starts from the kind’s defaults. The id field (disk `target`, interface `mac`) is set when adding and cannot change.",
          }),
          xml: z.string().max(16_384).optional().meta({
            description:
              "The device’s whole XML fragment, instead of `fields`. It must keep the device’s kind and id.",
          }),
        }),
      )
      .max(64),
  },
);
export type UpdateMachineDefinition = z.output<
  typeof updateMachineDefinitionSchema
>;

export const discardPendingDefinitionSchema = request(
  "DiscardPendingDefinitionDto",
  {
    expectedRevision: revision.meta({
      description: "The `revision` of the stored definition the caller read.",
    }),
  },
);
export type DiscardPendingDefinition = z.output<
  typeof discardPendingDefinitionSchema
>;

// ---------- answers ----------

const definition = {
  tuning: z.record(z.string(), z.string()).optional(),
  revision: z.string().meta({
    description:
      "A hash of the stored definition. Send it back as `expectedRevision`; any change to the definition changes it.",
  }),
  resources: named("MachineDefinitionResourcesDto", {
    vcpus: z.number().nullable(),
    memoryMiB: z.number().nullable(),
  }),
  devices: z.array(
    named("MachineDefinitionDeviceDto", {
      id: z.string().meta({
        description:
          "Stable while the device keeps its identity: `disk:<target>`, `interface:<mac>` or `<kind>:<index>`.",
      }),
      kind: z.enum(deviceKinds),
      summary: z.string().meta({
        description: "One line that names the device.",
      }),
      fields: z
        .record(
          z.string(),
          z.union([z.string(), z.number(), z.boolean()]).nullable(),
        )
        .meta({
          description:
            "The device’s typed fields; all of its kind’s fields are present, null where they do not apply. Disk: `device`, `target`, `bus`, `format`, `sourceType` (`file`, `volume`, `none`, `other`), `file`, `pool`, `volume`, `readOnly`, and I/O limits per second `totalBytesSec`, `readBytesSec`, `writeBytesSec`, `totalIopsSec`, `readIopsSec`, `writeIopsSec` (null: no limit; a total limit excludes the read and write limits of its measure; administrators only). Interface: `mac`, `sourceType` (`network`, `bridge`, `other`), `network`, `bridge`, `model`. Graphics: `type` (`vnc`, `spice`), `listen` (`address`, `socket`, `none`, `other`), `address`, `port` (null: automatic). `other` is read-only.",
        }),
      xml: z.string().meta({
        description:
          "The device’s own XML fragment, without a console password.",
      }),
    }),
  ),
  persistent: z.boolean().meta({
    description:
      "False for a transient machine, which has no stored definition to edit.",
  }),
  running: z.boolean().meta({ description: "Whether the machine runs now." }),
};

export const machineDefinitionSchema = named(
  "MachineDefinitionDto",
  definition,
);
export type MachineDefinition = z.output<typeof machineDefinitionSchema>;

export const machineDefinitionUpdateResponseSchema = named(
  "MachineDefinitionUpdateResponseDto",
  {
    ...definition,
    appliesAt: z.enum(["next-start", "already"]).meta({
      description:
        "`next-start`: the machine runs and gets the change at its next start; Rebroid never restarts it. `already`: the machine is shut off or nothing changed.",
    }),
  },
);
export type MachineDefinitionUpdateResponse = z.output<
  typeof machineDefinitionUpdateResponseSchema
>;

export const machineDefinitionPreviewSchema = named(
  "MachineDefinitionPreviewDto",
  { xml: z.string(), definition: machineDefinitionSchema },
);
export type MachineDefinitionPreview = z.output<
  typeof machineDefinitionPreviewSchema
>;

export const machineHostDeviceListSchema = z.array(
  named("MachineHostDeviceDto", {
    name: z.string(),
    type: z.enum(["pci", "usb", "mdev"]),
    source: z.string(),
  }),
);
export type MachineHostDevice = z.output<
  typeof machineHostDeviceListSchema
>[number];

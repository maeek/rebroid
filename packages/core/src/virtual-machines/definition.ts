import { z } from "zod";
import { request } from "../contracts/schema";
import { deviceFieldMaxLength, deviceKinds } from "./limits";

const revision = z.string().regex(/^[0-9a-f]{64}$/);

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

import { z } from "zod";
import { request } from "../contracts/schema";
import {
  libvirtNamePattern,
  snapshotDescriptionMaxLength,
  snapshotNameMaxLength,
} from "./limits";

export const setMachineAutostartSchema = request("SetMachineAutostartDto", {
  enabled: z.boolean().meta({
    description: "Whether libvirt starts the machine when its host starts.",
  }),
});
export type SetMachineAutostart = z.output<typeof setMachineAutostartSchema>;

export const createMachineSnapshotSchema = request("CreateMachineSnapshotDto", {
  name: z.string().regex(libvirtNamePattern).max(snapshotNameMaxLength),
  description: z.string().trim().max(snapshotDescriptionMaxLength).optional(),
});
export type CreateMachineSnapshot = z.output<
  typeof createMachineSnapshotSchema
>;

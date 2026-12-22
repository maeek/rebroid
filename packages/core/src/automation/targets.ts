import { z } from "zod";
import { hostIdSchema } from "../virtual-machines/common";
import type { WorkflowTargetKind } from "./target-capabilities";

const deviceTarget = z.strictObject({
  kind: z.literal("device" satisfies WorkflowTargetKind),
  id: z.string().min(1).max(120),
});

export const virtualMachineTargetSchema = z.strictObject({
  kind: z.literal("virtual-machine" satisfies WorkflowTargetKind),
  hostId: hostIdSchema,
  uuid: z.guid().toLowerCase(),
});

/** The machine a workflow runs on, by its kind. For servers: browser code reads `target-capabilities`. */
export const workflowTargetSchema = z.discriminatedUnion("kind", [
  deviceTarget,
  virtualMachineTargetSchema,
]);
export type WorkflowTargetRef = z.output<typeof workflowTargetSchema>;
export type VirtualMachineTargetRef = z.output<
  typeof virtualMachineTargetSchema
>;

import { z } from "zod";
import { hostIdSchema } from "../virtual-machines/common";
import type { WorkflowTargetKind } from "./target-capabilities";

export const deviceTargetSchema = z.strictObject({
  kind: z.literal("device" satisfies WorkflowTargetKind),
  id: z.string().min(1).max(120),
});

export const virtualMachineTargetSchema = z.strictObject({
  kind: z.literal("virtual-machine" satisfies WorkflowTargetKind),
  hostId: hostIdSchema,
  uuid: z.guid().toLowerCase(),
});

export const containerWorkspaceTargetSchema = z.strictObject({
  kind: z.literal("container-workspace" satisfies WorkflowTargetKind),
  id: z.guid().toLowerCase(),
});

export const containerTargetSchema = z.strictObject({
  kind: z.literal("container" satisfies WorkflowTargetKind),
  name: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$/),
  /** The Docker host behind an agent. Without one, or with `local`, it is Rebroid's own. */
  hostId: z
    .string()
    .regex(/^[a-zA-Z0-9-]{1,128}$/)
    .optional(),
  /** The container a person picked. Refused when the name belongs to another one by now. */
  id: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});

/** The machine a workflow runs on, by its kind. For servers: browser code reads `target-capabilities`. */
export const workflowTargetSchema = z.discriminatedUnion("kind", [
  deviceTargetSchema,
  virtualMachineTargetSchema,
  containerWorkspaceTargetSchema,
  containerTargetSchema,
]);
export type WorkflowTargetRef = z.output<typeof workflowTargetSchema>;
export type VirtualMachineTargetRef = z.output<
  typeof virtualMachineTargetSchema
>;
export type ContainerWorkspaceTargetRef = z.output<
  typeof containerWorkspaceTargetSchema
>;
export type ContainerTargetRef = z.output<typeof containerTargetSchema>;

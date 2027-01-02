import type { AutomationCommandOutputMetadata } from "../definition";
import type { WorkflowTargetKind } from "../target-capabilities";
import type { WorkflowTargetRef } from "../targets";

/** What a management step can name in one of its fields. */
export const managedKinds = [
  "android-device",
  "connected-phone",
  "virtual-machine",
  "container-workspace",
  "vm-template",
  "workspace-template",
  "image-registry",
  "container",
  "image",
  "network",
  "volume",
  "host",
  "host-network",
  "storage-pool",
  "storage-volume",
  "guest-tools",
  "apk",
  "egress-gateway",
  "remote-desktop",
  "workflow",
  "schedule",
  "webhook",
  "shortcut",
  "user",
  "group",
  "zone",
  "backup",
  "maintenance-task",
  "alert-destination",
  "ai-provider",
  "job",
] as const;
export type ManagedKind = (typeof managedKinds)[number];

/** Names an object. `label` is what people read and never reaches an operation. */
export type ManagedRef = (
  WorkflowTargetRef | { id: string; hostId?: string }
) & { label?: string };

/** The kind of target that objects of a kind are, for those on which a workflow can run. */
export const managedKindTargets: Readonly<
  Partial<Record<ManagedKind, WorkflowTargetKind>>
> = {
  "android-device": "device",
  "connected-phone": "device",
  "virtual-machine": "virtual-machine",
  "container-workspace": "container-workspace",
  container: "container",
};

interface FieldFacts {
  required?: true;
  nullable?: true;
  /** Takes a secret input and nothing else, so that no password is in a definition. */
  secret?: true;
}

/** A field of a management step, in the detail that checking and binding it takes. Web checks the value itself. */
export type ManagementField = FieldFacts &
  (
    | { type: "string" | "number" | "boolean" }
    | { type: "resource"; kind: ManagedKind; many?: true }
    | {
        type: "object";
        fields: Readonly<Record<string, ManagementField>>;
      }
    /** Takes no bindings inside. */
    | { type: "list" | "record" | "union" }
  );

export type ManagementStepName = `rebroid.${string}`;

/** An action of the public API as a step of a workflow. */
export interface ManagementAction {
  uses: ManagementStepName;
  /** The rule by which an administrator allows it. */
  rule: string;
  reads?: true;
  losesData?: true;
  fields: Readonly<Record<string, ManagementField>>;
  outputs: readonly AutomationCommandOutputMetadata[];
  /** The output that names what it made, and the step that removes that. Null when nothing does. */
  creates?: {
    output: string;
    undo: {
      uses: ManagementStepName;
      field: string;
      with: Record<string, unknown>;
    } | null;
  };
  /** What it does to the machine of the run, when it is about that one. */
  heldMachine?: "ends" | "again";
  /** The native step that does the same on the workflow's own machine. */
  twin?: string;
  /** Hardly anybody looks for it, so the editor shows it last. */
  rare?: true;
}

const managementPrefix = "rebroid.";

/** Whether the step is done by web for the account, and not by the engine on the machine of the run. */
export const isManagementStep = (uses: string) =>
  uses.startsWith(managementPrefix);

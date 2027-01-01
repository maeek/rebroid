import {
  containerEngineHostId,
  containerWorkspaceHostId,
  type WorkflowTargetKind,
} from "./target-capabilities";
import type { WorkflowTargetRef } from "./targets";

/** The host stored for a device. Every other kind has one. */
export const deviceHostId = "";

/** The host stored for a run without a machine, so that nobody takes it for a device or a virtual machine. */
export const noMachineHostId = "no-machine";

type HostedKind = Exclude<WorkflowTargetKind, "device">;

/** How a table keeps the machine that something starts a workflow on. */
export interface StoredTarget {
  /** Null for a device: whether it is managed or external is read when it is used. */
  targetKind: HostedKind | null;
  /** The libvirt host of a virtual machine, `containerWorkspaceHostId` or `containerEngineHostId`. Empty for a device. */
  targetHostId: string;
  targetDeviceId: string;
}

/** What names a machine among those of its kind. A virtual machine's is only unique on its host. */
export const targetIdOf = (target: WorkflowTargetRef) => {
  if (target.kind === "virtual-machine") return target.uuid;
  return target.kind === "container" ? target.name : target.id;
};

const hostIdOf = (target: WorkflowTargetRef) => {
  switch (target.kind) {
    case "virtual-machine":
      return target.hostId;
    case "container-workspace":
      return containerWorkspaceHostId;
    case "container":
      return containerEngineHostId;
    case "device":
      return deviceHostId;
  }
};

/** A container is kept by its name only, so it is found again once it was recreated. */
export const storedTargetColumns = (
  target: WorkflowTargetRef,
): StoredTarget => ({
  targetKind: target.kind === "device" ? null : target.kind,
  targetHostId: hostIdOf(target),
  targetDeviceId: targetIdOf(target),
});

/** The machine in the columns. A device comes without its own kind. */
export const storedTargetOf = ({
  targetKind,
  targetHostId,
  targetDeviceId,
}: StoredTarget): WorkflowTargetRef => {
  switch (targetKind) {
    case "virtual-machine":
      return { kind: targetKind, hostId: targetHostId, uuid: targetDeviceId };
    case "container-workspace":
      return { kind: targetKind, id: targetDeviceId };
    case "container":
      return { kind: targetKind, name: targetDeviceId };
    case null:
      return { kind: "device", id: targetDeviceId };
  }
};

/** How a table keeps what starts a workflow without a machine. Such a run holds its own workflow. */
export const noMachineColumns = (workflowId: string): StoredTarget => ({
  targetKind: null,
  targetHostId: noMachineHostId,
  targetDeviceId: workflowId,
});

/** The machine in the columns, or null where a workflow runs without one. */
export const storedMachineOf = (
  columns: StoredTarget,
): WorkflowTargetRef | null =>
  columns.targetHostId === noMachineHostId ? null : storedTargetOf(columns);

/** The kind whose machines are stored with this host. Undefined for the host of runs without a machine. */
export const targetKindOnHost = (
  targetHostId: string,
): StoredTarget["targetKind"] | undefined => {
  if (targetHostId === noMachineHostId) return undefined;
  if (targetHostId === deviceHostId) return null;
  if (targetHostId === containerWorkspaceHostId) return "container-workspace";
  return targetHostId === containerEngineHostId
    ? "container"
    : "virtual-machine";
};

/** The same UUID on two hosts is two machines. */
export const isSameTarget = (a: WorkflowTargetRef, b: WorkflowTargetRef) =>
  a.kind === b.kind &&
  hostIdOf(a) === hostIdOf(b) &&
  targetIdOf(a) === targetIdOf(b);

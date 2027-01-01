import type { ManagementAction } from "./action";

/**
 * The actions of the public API that are steps of a workflow, by their name there. Two of them for now, written by hand
 * in the form in which a spec of web will write all of them.
 */
export const managementActions: Readonly<Record<string, ManagementAction>> = {
  "rebroid.vm.createFromTemplate": {
    uses: "rebroid.vm.createFromTemplate",
    rule: "vm.create",
    fields: {
      template: { type: "resource", kind: "vm-template", required: true },
      displayName: { type: "string", nullable: true },
      color: { type: "string", nullable: true },
      start: { type: "boolean", required: true },
    },
    outputs: [
      {
        key: "machine",
        label: "Machine",
        type: "resource",
        kind: "virtual-machine",
        description: "The new virtual machine.",
      },
      {
        key: "name",
        label: "Name",
        type: "string",
        description: "What Rebroid calls the machine.",
      },
      {
        key: "state",
        label: "State",
        type: "string",
        description: "State of the machine after it was created.",
      },
    ],
    creates: {
      output: "machine",
      undo: {
        uses: "rebroid.vm.delete",
        field: "machine",
        with: { disks: "own", forceOff: true },
      },
    },
  },
  "rebroid.vm.delete": {
    uses: "rebroid.vm.delete",
    rule: "vm.delete",
    losesData: true,
    fields: {
      machine: { type: "resource", kind: "virtual-machine", required: true },
      disks: { type: "union", required: true },
      forceOff: { type: "boolean" },
    },
    outputs: [
      {
        key: "deleted",
        label: "Deleted disks",
        type: "array",
        description: "Volumes that were deleted with the machine.",
      },
      {
        key: "failed",
        label: "Kept disks",
        type: "array",
        description: "Volumes that could not be deleted.",
      },
    ],
    heldMachine: "ends",
  },
};

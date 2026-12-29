/** Where the runs of one managed or external device are read. */
export const deviceWorkflowRunsPath = (deviceId: string) =>
  `/api/bff/devices/${encodeURIComponent(deviceId)}/workflow-runs`

/** Where the runs of one container workspace are read. */
export const containerWorkspaceRunsPath = (id: string) =>
  `/api/bff/container-workspaces/${encodeURIComponent(id)}/workflow-runs`

/** Where the runs of one virtual machine are read. */
export const virtualMachineWorkflowRunsPath = ({ hostId, uuid }: { hostId: string; uuid: string }) =>
  `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}/workflow-runs`

import { parseContainerWorkspaceRecentId } from '@/shared/model/machines/container-workspace'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { isWorkspaceResource } from '@/shared/model/platform/resource-machine'
import type { WorkflowMachineRef } from '@/shared/contracts/automation'
import type { PlatformContainer } from '@/shared/contracts/platform'
import type { RecentApp } from '@/shared/contracts/recent-app'

/** A virtual machine as workflows name it. */
export const virtualMachineRef = ({ hostId, uuid }: { hostId: string; uuid: string }): WorkflowMachineRef => ({
  kind: 'virtual-machine',
  hostId,
  id: uuid
})

/** A recent machine as workflows name it. They never run on a remote desktop. */
export const recentMachineRef = ({
  id,
  vm,
  workspace,
  remote,
  external,
  connectionHref
}: Pick<
  RecentApp,
  'id' | 'vm' | 'workspace' | 'remote' | 'external' | 'connectionHref'
>): WorkflowMachineRef | null => {
  if (vm) return virtualMachineRef(vm)
  if (workspace) return { kind: 'container-workspace', id: parseContainerWorkspaceRecentId(id) ?? id }
  if (remote) return null
  return { kind: external || connectionHref ? 'external' : 'managed', id }
}

/**
 * A Docker container as workflows name it: the machine it belongs to, or itself by its name. The machines behind the
 * containers of an agent belong to another Rebroid.
 */
export const containerRef = ({
  hostId,
  names,
  applicationId,
  labels
}: Pick<PlatformContainer, 'names' | 'applicationId' | 'labels'> & { hostId: string }): WorkflowMachineRef | null => {
  const isLocal = isLocalDockerHost(hostId)
  if (applicationId && !isLocal) return null
  if (applicationId) return { kind: isWorkspaceResource(labels) ? 'container-workspace' : 'managed', id: applicationId }
  return names[0] ? { kind: 'container', ...(!isLocal && { hostId }), id: names[0] } : null
}

/** The Android device of a page, which has it as an external device or as one that Rebroid runs. */
export const deviceRef = (
  external: { id?: string } | undefined,
  managed: { id?: string } | undefined
): WorkflowMachineRef | null => {
  if (external) return external.id ? { kind: 'external', id: external.id } : null
  return managed?.id ? { kind: 'managed', id: managed.id } : null
}

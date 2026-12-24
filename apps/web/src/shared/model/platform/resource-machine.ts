import { containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { pagePath } from '@/shared/navigation/path'

/** The Docker labels of a container, network or volume that Rebroid made. */
type ResourceLabels = Readonly<Record<string, string>>

/** Whether the resource belongs to a container workspace. Those of Android devices may lack the label. */
export const isWorkspaceResource = (labels: ResourceLabels) => labels['com.rebroid.kind'] === 'container-workspace'

/** The page of the machine a resource belongs to. */
export const resourceMachineHref = (labels: ResourceLabels, machineId: string) =>
  isWorkspaceResource(labels)
    ? containerWorkspaceHref(machineId)
    : pagePath('/machines/android/[slug]', { slug: machineId })

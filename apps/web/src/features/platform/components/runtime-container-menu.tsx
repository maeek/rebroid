'use client'

import { withMachineActions, type MachineAction } from '@/shared/ui/machine-actions/machine-action'
import { MachineContextMenuItems } from '@/shared/ui/machine-actions/machine-action-menus'
import { useContainerActionGroups, type ContainerActionHandlers } from './use-container-action-groups'
import type { PlatformContainer } from '@/shared/contracts/platform'

const noActions: readonly MachineAction[] = []

/** Every action of a container's page, for its row. `extra` is what the list itself adds, such as Detach. */
export const ContainerMenu = ({
  container,
  busy,
  extra = noActions,
  ...handlers
}: ContainerActionHandlers & {
  container: PlatformContainer & { hostId: string }
  busy: boolean
  extra?: readonly MachineAction[]
}) => {
  const groupsFor = useContainerActionGroups()
  return (
    <MachineContextMenuItems groups={withMachineActions(groupsFor(container, { busy, ...handlers }), 'edit', extra)} />
  )
}

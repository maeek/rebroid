'use client'

import {
  IconActivity,
  IconBolt,
  IconCircleArrowUp,
  IconCopyPlus,
  IconCursorText,
  IconEye,
  IconFileText,
  IconPencil,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconRefresh,
  IconTerminal2,
  IconTrash
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { containerEditHref, containerResourceHref } from '@/shared/model/container-resource-href'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { isWorkspaceResource, resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import {
  machineActionGroups,
  type MachineAction,
  type MachineActionGroup
} from '@/shared/ui/machine-actions/machine-action'
import {
  containerChanges,
  type ContainerInstantAction,
  type ContainerPendingAction
} from '../details/runtime-container-detail/container-detail-utils'
import type { PlatformContainer } from '@/shared/contracts/platform'

export interface ContainerActionHandlers {
  onInstantAction: (action: ContainerInstantAction) => void
  onAction: (action: ContainerPendingAction) => void
  onRename: () => void
  onDuplicate: () => void
}

type Options = ContainerActionHandlers & {
  busy: boolean
  /** On the container's own page, which has its sections as tabs. */
  page?: boolean
}

/** The actions that the heading of a container's page shows as buttons. */
const headingActionIds: ReadonlySet<string> = new Set(['restart', 'unpause', 'start', 'stop', 'startFromMachine'])

/** Parts the groups into the buttons of the heading and the menu behind "…". */
export const splitHeadingActions = (groups: readonly MachineActionGroup[]) => ({
  buttons: groups.flatMap(({ actions }) => actions.filter(({ id }) => headingActionIds.has(id))),
  menu: groups.flatMap(({ id, actions }) => {
    const rest = actions.filter(action => !headingActionIds.has(action.id))
    return rest.length > 0 ? [{ id, actions: rest }] : []
  })
})

/** Every action of a container, for its row in a list and for its page. */
export const useContainerActionGroups = () => {
  const t = useTranslations('platform')
  const tViews = useTranslations('platformDetails.navigation.views')
  const tHeader = useTranslations('platformDetails.container.header')
  const tCommon = useTranslations('common.actions')

  return (
    container: PlatformContainer & { hostId: string },
    { busy, page = false, onInstantAction, onAction, onRename, onDuplicate }: Options
  ): MachineActionGroup[] => {
    const running = isContainerRunning(container)
    const can = containerChanges(container)
    const { restart } = can
    const instant = (id: ContainerInstantAction, label: string, icon: MachineAction['icon']): MachineAction => ({
      id,
      label,
      icon,
      disabled: busy,
      onSelect: () => onInstantAction(id)
    })
    const confirmed = (
      id: string,
      label: string,
      icon: MachineAction['icon'],
      action: ContainerPendingAction
    ): MachineAction => ({ id, label, icon, disabled: busy, onSelect: () => onAction(action) })
    const machineHref =
      container.applicationId && !container.orphaned
        ? resourceMachineHref(container.labels, container.applicationId)
        : null
    const machineIcon = resourceIcons[isWorkspaceResource(container.labels) ? 'workspace' : 'androidDevice']

    return machineActionGroups({
      open: [
        !page && {
          id: 'details',
          label: t('inventory.details'),
          icon: IconEye,
          href: containerResourceHref(container)
        },
        !page && {
          id: 'logs',
          label: tViews('logs'),
          icon: IconFileText,
          href: containerResourceHref(container, 'logs')
        },
        !page &&
          running && {
            id: 'processes',
            label: tViews('processes'),
            icon: IconActivity,
            href: containerResourceHref(container, 'processes')
          },
        !page &&
          running &&
          isLocalDockerHost(container.hostId) &&
          !container.ownService && {
            id: 'terminal',
            label: tViews('terminal'),
            icon: IconTerminal2,
            href: containerResourceHref(container, 'terminal')
          },
        // The page links its machine among the details while the container runs.
        machineHref &&
          !(page && running) && {
            id: running ? 'openMachine' : 'startFromMachine',
            label: running ? t('inventory.openApplication') : t('containers.startFromDevice'),
            icon: machineIcon,
            href: machineHref
          }
      ],
      power: [
        can.start && instant('start', tCommon('start'), IconPlayerPlayFilled),
        can.unpause && instant('unpause', tHeader('resume'), IconPlayerPlayFilled),
        restart && confirmed('restart', tCommon('restart'), IconRefresh, restart),
        can.stop && confirmed('stop', tCommon('stop'), IconPlayerStopFilled, 'stop'),
        can.pause && instant('pause', tHeader('pause'), IconPlayerPauseFilled)
      ],
      edit: [
        can.update && confirmed('update', tHeader('update'), IconCircleArrowUp, 'update'),
        can.edit && {
          id: 'edit',
          label: tHeader('edit'),
          icon: IconPencil,
          disabled: busy,
          href: containerEditHref(container)
        },
        can.duplicate && {
          id: 'duplicate',
          label: tHeader('duplicate'),
          icon: IconCopyPlus,
          disabled: busy,
          onSelect: onDuplicate
        },
        can.rename && {
          id: 'rename',
          label: tHeader('rename'),
          icon: IconCursorText,
          disabled: busy,
          onSelect: onRename
        }
      ],
      danger: [
        can.kill && confirmed('kill', tHeader('kill'), IconBolt, 'kill'),
        can.remove && confirmed('remove', tCommon('remove'), IconTrash, 'remove')
      ]
    })
  }
}

'use client'

import { dockerRowId } from '@/shared/model/platform/docker-host'
import { containerRef } from '@/shared/model/workflows/machine-refs'
import { DuplicateContainerDialog } from '../container-edit/duplicate-container-dialog'
import { ContainerActionDialog } from './container-action-dialog'
import { RenameContainerDialog } from './rename-container-dialog'
import type { useRuntimeContainerActions } from '../../hooks/use-runtime-container-actions'
import type { PlatformContainer } from '@/shared/contracts/platform'

type Row = PlatformContainer & { hostId: string }

/** What the actions of a container ask, for its page and for every list. Render it once, outside the menus. */
export const ContainerActionDialogs = <Shown extends Row>({
  actions,
  nameOf = container => container.names[0] ?? container.shortId
}: {
  actions: ReturnType<typeof useRuntimeContainerActions<Shown>>
  nameOf?: (container: Shown) => string
}) => {
  const { pendingAction, busyId } = actions
  return (
    <>
      <ContainerActionDialog
        action={pendingAction?.type ?? null}
        name={pendingAction ? nameOf(pendingAction.container) : ''}
        machine={pendingAction && containerRef(pendingAction.container)}
        pending={Boolean(pendingAction && busyId === dockerRowId(pendingAction.container))}
        forceRemove={actions.forceRemove}
        onForceRemoveChange={actions.setForceRemove}
        onConfirm={() => void actions.runContainerAction()}
        onClose={actions.dismissContainerAction}
      />
      <RenameContainerDialog
        target={actions.renaming}
        onClose={actions.closeRename}
        onRenamed={actions.refresh}
      />
      <DuplicateContainerDialog
        target={actions.duplicating}
        onClose={actions.closeDuplicate}
        onCreated={actions.refresh}
      />
    </>
  )
}

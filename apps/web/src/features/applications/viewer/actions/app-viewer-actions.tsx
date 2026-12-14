'use client'

import type { ReactNode } from 'react'
import { useApplicationViewerContext } from '@/features/applications/detail/application-viewer-context'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { hasPermission } from '@/shared/permissions/permissions'
import { AppActionsMenu, AppHeaderActionsRow } from './app-actions-menu'
import { AppViewerOpenAsMeAction } from './app-viewer-open-as-me-action'
import { RuntimePowerButton } from './app-viewer-power-action/controls/runtime-power-button'
import { useRuntimePowerActionContext } from './app-viewer-power-action/runtime-power-action-context'
import { useAppDeletion } from './use-app-deletion'

/**
 * The device header's actions. Every app tab renders them, so Start or Stop and the same device actions menu stay in
 * one place whichever tab is open.
 */
export const AppViewerActions = ({
  menuItems,
  startBlockedReason
}: {
  /** Tab-specific items, listed with the device actions. */
  menuItems?: ReactNode
  /** Disables Start, Restart and Recreate and says why, such as unsaved configuration edits. */
  startBlockedReason?: string
}) => {
  const { app, initialSettings, isForeignOwnedApp, permissions } = useApplicationViewerContext()
  const { canRunPrimary, dialogDisabled, menuActions } = useRuntimePowerActionContext()
  const deletion = useAppDeletion(app, initialSettings)
  const canDelete = hasPermission(permissions, 'applications:delete')

  return (
    <AppHeaderActionsRow>
      {isForeignOwnedApp && hasPermission(permissions, 'applications:create') ? (
        <AppViewerOpenAsMeAction app={app} />
      ) : null}
      {canRunPrimary ? <RuntimePowerButton startBlockedReason={startBlockedReason} /> : null}
      <AppActionsMenu
        deviceId={app?.id}
        profilesHref={app ? appResourceHref(app.id, 'profiles') : undefined}
        runtimeActions={menuActions}
        runtimeDisabled={dialogDisabled}
        startBlockedReason={startBlockedReason}
        deleteTrigger={canDelete ? deletion.trigger : undefined}
      >
        {menuItems}
      </AppActionsMenu>
      {canDelete ? deletion.dialog : null}
    </AppHeaderActionsRow>
  )
}

'use client'

import { useState } from 'react'
import { IconSettings, IconTerminal2 } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Visible } from '@/components/ui/visible'
import { useApplicationViewerContext } from '@/features/applications/detail/application-viewer-context'
import { AppLogsDialog } from '@/features/applications/viewer/logs/app-logs-dialog'
import { cn } from '@/lib/utils'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { hasPermission } from '@/shared/permissions/permissions'
import { AppActionsMenu, type AppDeleteMenuTrigger } from './app-actions-menu'
import { AppViewerDeleteAction } from './app-viewer-delete-action'
import { AppViewerOpenAsMeAction } from './app-viewer-open-as-me-action'
import { RuntimePowerButton } from './app-viewer-power-action/controls/runtime-power-button'
import { useRuntimePowerActionContext } from './app-viewer-power-action/runtime-power-action-context'

/**
 * The device header's actions. Every app tab renders them, so Start or Stop and the same device actions menu stay in
 * one place whichever tab is open.
 */
export const AppViewerActions = ({
  className,
  mode = 'workspace'
}: {
  className?: string
  mode?: 'workspace' | 'details' | 'resource'
}) => {
  const { app, initialSettings, isForeignOwnedApp, permissions } = useApplicationViewerContext()
  const { dialogDisabled, menuActions } = useRuntimePowerActionContext()
  const [logsOpen, setLogsOpen] = useState(false)
  const canUseRuntime = !isForeignOwnedApp
  const canStart = hasPermission(permissions, 'applications:start')
  const canStop = hasPermission(permissions, 'applications:stop')
  const canViewLogs = canUseRuntime && hasPermission(permissions, 'applications:view-logs')
  const canDelete = hasPermission(permissions, 'applications:delete')
  const showSettingsAction = Boolean(app?.id) && (mode === 'workspace' || mode === 'details')
  const showLogsAction = canViewLogs && mode === 'details'

  const menu = (deleteTrigger?: AppDeleteMenuTrigger) => (
    <AppActionsMenu
      deviceId={app?.id}
      profilesHref={app ? appResourceHref(app.id, 'profiles') : undefined}
      runtimeActions={canUseRuntime ? menuActions : []}
      runtimeDisabled={dialogDisabled}
      deleteTrigger={deleteTrigger}
    />
  )

  return (
    <div className={cn('flex flex-row flex-wrap items-center justify-end gap-1.5', className)}>
      <Visible when={canViewLogs}>
        <AppLogsDialog
          app={app}
          open={logsOpen}
          onOpenChange={setLogsOpen}
          hideTrigger
        />
      </Visible>
      <Visible when={isForeignOwnedApp && hasPermission(permissions, 'applications:create')}>
        <AppViewerOpenAsMeAction app={app} />
      </Visible>
      <Visible when={canUseRuntime && (app?.running ? canStop : canStart)}>
        <RuntimePowerButton />
      </Visible>
      <Visible when={showSettingsAction}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              asChild
              variant='secondary'
              size='icon-md'
              aria-label='Manage application settings'
            >
              <Link href={`/devices/${app?.id}?view=configuration`}>
                <IconSettings className='size-4' />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Settings</TooltipContent>
        </Tooltip>
      </Visible>
      <Visible when={showLogsAction}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant='secondary'
              size='icon-md'
              aria-label='View application logs'
              onClick={() => setLogsOpen(true)}
            >
              <IconTerminal2 className='size-4' />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Logs</TooltipContent>
        </Tooltip>
      </Visible>
      {canDelete ? (
        <AppViewerDeleteAction
          app={app}
          initialSettings={initialSettings}
          renderTrigger={trigger => menu(trigger)}
        />
      ) : (
        menu()
      )}
    </div>
  )
}

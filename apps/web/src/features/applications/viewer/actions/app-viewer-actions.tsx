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
import { hasPermission } from '@/shared/permissions/permissions'
import { AppViewerDeleteAction } from './app-viewer-delete-action'
import { AppViewerOpenAsMeAction } from './app-viewer-open-as-me-action'
import { RuntimePowerControls } from './app-viewer-power-action/controls/runtime-power-controls'

export const AppViewerActions = ({
  className,
  mode = 'workspace'
}: {
  className?: string
  mode?: 'workspace' | 'details' | 'resource'
}) => {
  const { app, initialSettings, isForeignOwnedApp, permissions } = useApplicationViewerContext()
  const [logsOpen, setLogsOpen] = useState(false)
  const canUseRuntime = !isForeignOwnedApp
  const canStart = hasPermission(permissions, 'applications:start')
  const canStop = hasPermission(permissions, 'applications:stop')
  const canViewLogs = canUseRuntime && hasPermission(permissions, 'applications:view-logs')
  const canDelete = mode === 'details' && hasPermission(permissions, 'applications:delete')
  const showSettingsAction = Boolean(app?.id) && (mode === 'workspace' || mode === 'details')
  const showLogsAction = canViewLogs && mode === 'details'

  return (
    <div className={cn('flex flex-row flex-wrap justify-end gap-2 items-center', className)}>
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
        <RuntimePowerControls />
      </Visible>
      <Visible when={canDelete}>
        <AppViewerDeleteAction
          app={app}
          initialSettings={initialSettings}
        />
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
    </div>
  )
}

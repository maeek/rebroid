'use client'

import { Children, Fragment, type ReactNode } from 'react'
import { IconDatabase, IconDots, IconFileExport, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { exportDeviceDefinition } from '@/features/applications/definition/export-device-definition'
import { useFailureText } from '@/hooks/use-failure-text'
import type { RuntimeMenuAction } from '@/features/applications/viewer/actions/app-viewer-power-action/types'
import type { AppDeletionTrigger } from '@/features/applications/viewer/actions/use-app-deletion'

/** Lays out the device header's actions, shared by the live header and its loading skeleton. */
export const AppHeaderActionsRow = ({ children }: { children: ReactNode }) => (
  <div className='flex flex-row flex-wrap items-center justify-end gap-1.5'>{children}</div>
)

/**
 * The device header's single overflow menu. Every app tab renders the same groups in the same order: runtime
 * actions, device actions, then Delete. A tab adds its own items to the device group through `children`.
 */
export const AppActionsMenu = ({
  deviceId,
  profilesHref,
  runtimeActions = [],
  runtimeDisabled = false,
  startBlockedReason,
  deleteTrigger,
  children
}: {
  /** Offers the definition export. The loading skeleton leaves everything out, which disables the menu. */
  deviceId?: string
  profilesHref?: string
  runtimeActions?: RuntimeMenuAction[]
  /** Disables every runtime action while the app is busy or a runtime action is pending. */
  runtimeDisabled?: boolean
  /** Disables the actions that start the runtime and says why, such as unsaved configuration edits. */
  startBlockedReason?: string
  deleteTrigger?: AppDeletionTrigger
  children?: ReactNode
}) => {
  const t = useTranslations('viewer.actions')
  const failureText = useFailureText()
  const runtimeGroup = runtimeActions.map(action => (
    <DropdownMenuItem
      key={action.key}
      className='gap-2'
      disabled={runtimeDisabled || action.disabled || (action.startsRuntime && Boolean(startBlockedReason))}
      onSelect={action.onSelect}
    >
      {action.icon}
      {action.label}
    </DropdownMenuItem>
  ))
  if (startBlockedReason && runtimeActions.some(action => action.startsRuntime)) {
    runtimeGroup.push(
      <p
        key='start-blocked'
        className='max-w-56 px-2.5 py-1.5 text-xs/4 text-foreground-muted'
      >
        {startBlockedReason}
      </p>
    )
  }
  const deviceGroup = [
    ...Children.toArray(children),
    profilesHref ? (
      <DropdownMenuItem
        key='profiles'
        asChild
        className='gap-2'
      >
        <Link href={profilesHref}>
          <IconDatabase className='size-4' />
          {t('profiles')}
        </Link>
      </DropdownMenuItem>
    ) : null,
    deviceId ? (
      <DropdownMenuItem
        key='export'
        className='gap-2'
        onSelect={() => void exportDeviceDefinition(failureText, deviceId)}
      >
        <IconFileExport className='size-4' />
        {t('exportDefinition')}
      </DropdownMenuItem>
    ) : null
  ].filter(Boolean)
  const deleteGroup = deleteTrigger
    ? [
        <DropdownMenuItem
          key='delete'
          className='gap-2 text-danger'
          disabled={deleteTrigger.disabled}
          onSelect={deleteTrigger.onSelect}
        >
          <IconTrash className='size-4' />
          {deleteTrigger.label}
        </DropdownMenuItem>
      ]
    : []
  const groups = [runtimeGroup, deviceGroup, deleteGroup].filter(group => group.length > 0)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='outline'
          size='icon-md'
          aria-label={t('deviceActions')}
          className='aria-expanded:bg-control-border aria-expanded:hover:bg-control-border'
          disabled={groups.length === 0}
        >
          <IconDots
            aria-hidden
            className='size-4'
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='end'
        className='min-w-48'
      >
        {groups.map((group, index) => (
          <Fragment key={index}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            {group}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

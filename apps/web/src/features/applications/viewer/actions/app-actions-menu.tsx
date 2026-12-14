'use client'

import type { ReactNode } from 'react'
import { IconDatabase, IconDots, IconFileExport, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { exportDeviceDefinition } from '@/features/applications/definition/export-device-definition'
import type { RuntimeMenuAction } from '@/features/applications/viewer/actions/app-viewer-power-action/types'

export type AppDeleteMenuTrigger = { disabled: boolean; label: string; onClick: () => void }

/**
 * The device header's single overflow menu. Every app tab renders the same groups in the same order: runtime
 * actions, device actions, then Delete. A tab may add its own items to the device group through `children`.
 */
export const AppActionsMenu = ({
  deviceId,
  profilesHref,
  runtimeActions = [],
  runtimeDisabled = false,
  deleteTrigger,
  children
}: {
  /** Offers the definition export. The loading skeleton leaves it out, which disables the menu. */
  deviceId?: string
  profilesHref?: string
  runtimeActions?: RuntimeMenuAction[]
  /** Disables every runtime action while the app is busy or a runtime action is pending. */
  runtimeDisabled?: boolean
  deleteTrigger?: AppDeleteMenuTrigger
  children?: ReactNode
}) => {
  const hasDeviceGroup = Boolean(children || profilesHref || deviceId)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='outline'
          size='icon-md'
          aria-label='Device actions'
          className='aria-expanded:bg-control-border aria-expanded:hover:bg-control-border'
          disabled={!deviceId && !profilesHref && runtimeActions.length === 0 && !deleteTrigger}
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
        {runtimeActions.map(action => (
          <DropdownMenuItem
            key={action.key}
            className='gap-2'
            disabled={runtimeDisabled || action.disabled}
            onSelect={action.onSelect}
          >
            {action.icon}
            {action.label}
          </DropdownMenuItem>
        ))}
        {runtimeActions.length > 0 && hasDeviceGroup ? <DropdownMenuSeparator /> : null}
        {children}
        {profilesHref ? (
          <DropdownMenuItem
            asChild
            className='gap-2'
          >
            <Link href={profilesHref}>
              <IconDatabase className='size-4' />
              Profiles
            </Link>
          </DropdownMenuItem>
        ) : null}
        {deviceId ? (
          <DropdownMenuItem
            className='gap-2'
            onSelect={() => void exportDeviceDefinition(deviceId)}
          >
            <IconFileExport className='size-4' />
            Export definition
          </DropdownMenuItem>
        ) : null}
        {deleteTrigger ? (
          <>
            {runtimeActions.length > 0 || hasDeviceGroup ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem
              className='gap-2 text-danger'
              disabled={deleteTrigger.disabled}
              onSelect={deleteTrigger.onClick}
            >
              <IconTrash className='size-4' />
              {deleteTrigger.label}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

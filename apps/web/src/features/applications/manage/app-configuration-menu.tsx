import type { ReactNode } from 'react'
import { IconDatabase, IconDotsVertical, IconFileExport } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { exportDeviceDefinition } from '@/features/applications/definition/export-device-definition'

export const AppConfigurationMenu = ({
  deviceId,
  profilesHref,
  children
}: {
  /** Offers the definition export. The loading skeleton leaves it out, which disables the menu. */
  deviceId?: string
  profilesHref?: string
  children?: ReactNode
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button
        type='button'
        variant='secondary'
        size='icon-md'
        aria-label='More configuration actions'
        disabled={!deviceId && !profilesHref}
      >
        <IconDotsVertical className='size-4' />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align='end'>
      {profilesHref ? (
        <DropdownMenuItem asChild>
          <Link href={profilesHref}>
            <IconDatabase className='size-4' />
            Profiles
          </Link>
        </DropdownMenuItem>
      ) : null}
      {deviceId ? (
        <DropdownMenuItem onSelect={() => void exportDeviceDefinition(deviceId)}>
          <IconFileExport className='size-4' />
          Export definition
        </DropdownMenuItem>
      ) : null}
      {children}
    </DropdownMenuContent>
  </DropdownMenu>
)

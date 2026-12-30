'use client'

import { IconDots } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { ConnectionAccess } from './connection-access'
import type { DeviceConnection } from './use-device-connection'
import type { ExternalDevice } from '@/shared/contracts/external-device'

export const ConnectionActionsMenu = ({
  device,
  access: { ready, canCheck, canRemember },
  connection,
  onRemember,
  onForget
}: {
  device: ExternalDevice
  access: ConnectionAccess
  connection: DeviceConnection
  onRemember: () => void
  onForget: () => void
}) => {
  const tc = useTranslations('applications.externalDevices.connection')
  const { state, attemptId } = device.connection
  const offersCheck = !ready && canCheck
  const offersDisconnect = !ready && state !== 'disconnected'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='secondary'
          size='icon-md'
          aria-label={tc('actions')}
          title={tc('actions')}
          disabled={Boolean(connection.pending)}
        >
          <IconDots aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        {offersCheck ? (
          <DropdownMenuItem onSelect={() => void connection.send({ action: 'refresh' })}>
            {tc('checkConnection')}
          </DropdownMenuItem>
        ) : null}
        {offersDisconnect ? (
          <DropdownMenuItem onSelect={() => void connection.send({ action: 'disconnect' })}>
            {attemptId && state !== 'offline' ? tc('cancelConnection') : tc('disconnect')}
          </DropdownMenuItem>
        ) : null}
        {ready && canRemember && !device.remembered ? (
          <DropdownMenuItem onSelect={onRemember}>{tc('rememberDevice')}</DropdownMenuItem>
        ) : null}
        {device.remembered ? (
          <DropdownMenuItem onSelect={() => void connection.send({ action: 'forget-trust' })}>
            {tc('stopRemembering')}
          </DropdownMenuItem>
        ) : null}
        {offersCheck || offersDisconnect || (ready && canRemember) || device.remembered ? (
          <DropdownMenuSeparator />
        ) : null}
        <DropdownMenuItem
          className='text-danger'
          onSelect={onForget}
        >
          {tc('forgetDevice')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

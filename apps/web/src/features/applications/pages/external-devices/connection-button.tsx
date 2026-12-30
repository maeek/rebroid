'use client'

import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import type { ConnectionRequest, DeviceConnection } from './use-device-connection'

/** Makes one change to the connection, and waits while any other is under way. */
export const ConnectionButton = ({
  connection,
  request,
  primary = false,
  children
}: {
  connection: DeviceConnection
  request: ConnectionRequest
  primary?: boolean
  children: string
}) => {
  const tc = useTranslations('applications.externalDevices.connection')
  return (
    <MutationButton
      type='button'
      variant={primary ? 'primary' : 'outline'}
      pending={connection.pending === request.action}
      pendingLabel={tc('working')}
      disabled={Boolean(connection.pending)}
      onClick={() => void connection.send(request)}
    >
      {children}
    </MutationButton>
  )
}

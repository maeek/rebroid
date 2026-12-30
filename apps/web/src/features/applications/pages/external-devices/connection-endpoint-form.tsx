'use client'

import { isExternalAdbTcpEndpoint } from '@rebroid/core/android/android-device'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import styles from './connection-setup.module.css'
import type { DeviceConnection } from './use-device-connection'

/** Connects to the saved address of a device, or to a new one. */
export const ConnectionEndpointForm = ({
  connection,
  newEndpoint,
  onNewEndpointChange,
  canChangeEndpoint,
  retries
}: {
  connection: DeviceConnection
  /** Undefined connects to the saved address. */
  newEndpoint: string | undefined
  onNewEndpointChange: (endpoint: string | undefined) => void
  canChangeEndpoint: boolean
  /** Whether the last connection failed. */
  retries: boolean
}) => {
  const tc = useTranslations('applications.externalDevices.connection')
  const { pending, send } = connection
  const endpoint = newEndpoint?.trim()
  const incomplete = endpoint !== undefined && !isExternalAdbTcpEndpoint(endpoint)
  const connect = async () => {
    if (await send({ action: 'connect', endpoint })) onNewEndpointChange(undefined)
  }
  return (
    <form
      className={styles.endpointForm}
      onSubmit={event => {
        event.preventDefault()
        if (!pending && !incomplete) void connect()
      }}
    >
      {newEndpoint !== undefined && (
        <FormField
          label={tc('newAddressLabel')}
          layout='vertical'
        >
          <Input
            placeholder='192.168.1.20:38115'
            value={newEndpoint}
            disabled={Boolean(pending)}
            onChange={event => onNewEndpointChange(event.target.value)}
          />
        </FormField>
      )}
      <div className={styles.actions}>
        <MutationButton
          type='submit'
          pending={pending === 'connect'}
          pendingLabel={tc('connecting')}
          disabled={Boolean(pending) || incomplete}
        >
          {retries ? tc('retryConnection') : tc('connect')}
        </MutationButton>
        {canChangeEndpoint && (
          <Button
            type='button'
            variant='ghost'
            disabled={Boolean(pending)}
            onClick={() => onNewEndpointChange(newEndpoint === undefined ? '' : undefined)}
          >
            {newEndpoint === undefined ? tc('useNewAddress') : tc('useSavedAddress')}
          </Button>
        )}
      </div>
    </form>
  )
}

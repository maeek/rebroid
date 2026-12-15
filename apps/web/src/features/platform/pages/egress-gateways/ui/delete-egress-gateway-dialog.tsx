'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { ActionResultError } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { EgressGatewaysApi } from '../egress-gateways-api'
import type { EgressGateway, EgressRoutedDevice } from '@/shared/contracts/egress-gateways'

const DevicesStillRouted = ({
  gateway,
  devices,
  onClose
}: {
  gateway: EgressGateway
  devices: EgressRoutedDevice[]
  onClose: () => void
}) => {
  const t = useTranslations('platformEgressGateways')
  const [open, setOpen] = useState(true)
  return (
    <Dialog
      modal
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={next => {
        if (!next) onClose()
      }}
    >
      <DialogContent
        className='sm:max-w-[30rem]'
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>{t('delete.inUseTitle', { name: gateway.name })}</DialogTitle>
          <DialogDescription>{t('delete.inUseDescription')}</DialogDescription>
        </DialogHeader>
        <ul
          aria-label={t('delete.devicesLabel')}
          className='scrollbar-thin grid max-h-64 gap-1 overflow-y-auto text-sm'
        >
          {devices.map(device => (
            <li key={device.id}>
              <ResourceLink href={appResourceHref(device.id, 'network')}>{device.name}</ResourceLink>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button
            type='button'
            variant='secondary'
            onClick={() => setOpen(false)}
          >
            {t('actions.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Mounted per gateway. The orchestrator refuses while devices use it and names them; they are listed here. */
export const DeleteEgressGatewayDialog = ({
  gateway,
  api,
  onDeleted,
  onClosed
}: {
  gateway: EgressGateway
  api: Pick<EgressGatewaysApi, 'remove'>
  onDeleted: (gateway: EgressGateway) => void
  onClosed: () => void
}) => {
  const t = useTranslations('platformEgressGateways')
  const failureText = useFailureText()
  const [open, setOpen] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [devices, setDevices] = useState<EgressRoutedDevice[] | null>(null)
  const [showDevices, setShowDevices] = useState(false)

  const confirm = async () => {
    setPending(true)
    setError('')
    try {
      const result = await api.remove(gateway.id)
      if (result.ok) {
        onDeleted(gateway)
        setOpen(false)
        return
      }
      if (result.error.devices?.length) {
        setDevices(result.error.devices)
        setOpen(false)
        return
      }
      setError(failureText.message(new ActionResultError(result.error)))
    } finally {
      setPending(false)
    }
  }

  if (devices && showDevices)
    return (
      <DevicesStillRouted
        gateway={gateway}
        devices={devices}
        onClose={onClosed}
      />
    )
  return (
    <ConfirmMutationDialog
      open={open}
      title={t('delete.title', { name: gateway.name })}
      description={t('delete.description')}
      confirmLabel={t('actions.deleteGateway')}
      pending={pending}
      pendingLabel={t('delete.pending')}
      error={error}
      onConfirm={() => void confirm()}
      onOpenChange={next => {
        if (!next) setOpen(false)
      }}
      onClosed={() => {
        // A refusal swaps the confirmation for the list of devices once it has closed.
        if (devices) setShowDevices(true)
        else onClosed()
      }}
    />
  )
}

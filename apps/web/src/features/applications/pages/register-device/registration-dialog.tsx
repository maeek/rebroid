'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { TcpEndpointFields, TransportLinks, UsbCandidateFields } from './registration-fields'
import { useExternalDeviceRegistration } from './use-external-device-registration'
import { WirelessPairingPanel } from './wireless-pairing-panel'
import type { ExternalDevice } from '@/shared/contracts/external-device'

const registrationDescription = (paired: boolean, canConnect: boolean) => {
  if (paired) return 'pairedDescription'
  if (canConnect) return 'connectDescription'
  return 'registerOnlyDescription'
}

export function ExternalDeviceRegistrationDialog({
  open,
  onClose,
  onRegistered,
  canEnrollUsb,
  canConnect,
  canManageBroker = false
}: {
  open: boolean
  onClose: () => void
  onRegistered: (device: ExternalDevice) => void
  canEnrollUsb: boolean
  canConnect: boolean
  canManageBroker?: boolean
}) {
  const t = useTranslations('applications.registerDevice.dialog')
  const registration = useExternalDeviceRegistration({ canConnect, canEnrollUsb, onRegistered })
  const { state, dispatch, transport, wirelessOpen, busy } = registration
  const { paired } = state

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen, event) => {
        if (nextOpen) return
        if (state.pending) {
          event.cancel()
          return
        }
        onClose()
      }}
      onOpenChangeComplete={nextOpen => {
        if (!nextOpen) registration.reset()
      }}
    >
      <DialogContent
        data-editor-dialog=''
        className='sm:max-w-2xl'
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t(registrationDescription(Boolean(paired), canConnect))}</DialogDescription>
        </DialogHeader>
        <form
          className='grid min-w-0 gap-4'
          onSubmit={event => {
            event.preventDefault()
            void registration.register(event.currentTarget)
          }}
        >
          {transport === 'tcp' ? (
            <div className='grid gap-3'>
              {open && wirelessOpen && canConnect ? (
                <WirelessPairingPanel
                  canManageBroker={canManageBroker}
                  initialAddress={state.address}
                  onPaired={(host, connectionPort) => dispatch({ type: 'paired', host, port: connectionPort })}
                />
              ) : null}
              {paired && !wirelessOpen ? (
                <div className='flex flex-wrap items-center justify-between gap-2 text-sm'>
                  <p
                    role='status'
                    className='min-w-0 [overflow-wrap:anywhere]'
                  >
                    {paired.port
                      ? t('pairedWithPort', { host: paired.host, port: paired.port })
                      : t('pairedWithoutPort', { host: paired.host })}
                  </p>
                  {state.showPairedSummary ? (
                    <Button
                      type='button'
                      size='sm'
                      variant='ghost'
                      onClick={() => dispatch({ type: 'edit-paired-address' })}
                    >
                      {t('editAddress')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <TcpEndpointFields
                registration={registration}
                canManageBroker={canManageBroker}
              />
            </div>
          ) : (
            <UsbCandidateFields registration={registration} />
          )}
          <div hidden={wirelessOpen}>
            <FormField
              label={t('nameLabel')}
              layout='vertical'
            >
              <Input
                name='name'
                autoComplete='off'
                placeholder={transport === 'usb' || paired ? t('phonePlaceholder') : t('vmPlaceholder')}
                required={!wirelessOpen}
                minLength={2}
                maxLength={100}
              />
            </FormField>
          </div>
          {state.error ? <Notice tone='danger'>{state.error}</Notice> : null}
          <DialogActions
            className='border-t border-surface-border pt-3'
            leading={
              <TransportLinks
                registration={registration}
                canConnect={canConnect}
                canEnrollUsb={canEnrollUsb}
              />
            }
            cancelDisabled={busy}
            pending={state.pending === 'register'}
            disabled={!registration.canSubmit}
            pendingLabel={t('registering')}
            submitLabel={wirelessOpen ? undefined : t('title')}
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}

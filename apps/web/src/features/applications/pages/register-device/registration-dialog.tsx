'use client'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { TcpEndpointFields, TransportLinks, UsbCandidateFields } from './registration-fields'
import { useExternalDeviceRegistration } from './use-external-device-registration'
import { WirelessPairingPanel } from './wireless-pairing-panel'
import type { ExternalDevice } from '@/shared/contracts/external-device'

const registrationDescription = (paired: boolean, canConnect: boolean) => {
  if (paired) return 'Give your paired device a name and register it. Next, connect and verify it to open the viewer.'
  if (canConnect) return 'Pair an Android phone over Wi-Fi or register an existing ADB connection.'
  return 'You can register this device now. Ask an administrator for Use external devices permission to connect it.'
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
  const registration = useExternalDeviceRegistration({ canConnect, canEnrollUsb, onRegistered })
  const { state, dispatch, transport, wirelessOpen, busy } = registration
  const { pairingFeedback } = state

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
          <DialogTitle>{inventoryLabels.enroll}</DialogTitle>
          <DialogDescription>{registrationDescription(Boolean(pairingFeedback), canConnect)}</DialogDescription>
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
              {pairingFeedback && !wirelessOpen ? (
                <Notice
                  tone='success'
                  description={pairingFeedback}
                  actions={
                    state.showPairedSummary ? (
                      <Button
                        type='button'
                        size='sm'
                        variant='ghost'
                        onClick={() => dispatch({ type: 'edit-paired-address' })}
                      >
                        Edit address
                      </Button>
                    ) : undefined
                  }
                />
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
              label='Name'
              layout='vertical'
            >
              <Input
                name='name'
                autoComplete='off'
                placeholder={transport === 'usb' || pairingFeedback ? 'Lab phone…' : 'Android test VM…'}
                required={!wirelessOpen}
                minLength={2}
                maxLength={100}
              />
            </FormField>
          </div>
          {state.error ? <Notice tone='danger'>{state.error}</Notice> : null}
          <DialogFooter className='border-t border-surface-border pt-3'>
            <TransportLinks
              registration={registration}
              canConnect={canConnect}
              canEnrollUsb={canEnrollUsb}
            />
            <DialogClose asChild>
              <Button
                type='button'
                variant='secondary'
                disabled={busy}
              >
                Cancel
              </Button>
            </DialogClose>
            {!wirelessOpen && (
              <MutationButton
                type='submit'
                pending={state.pending === 'register'}
                disabled={!registration.canSubmit}
                pendingLabel='Registering…'
              >
                {inventoryLabels.enroll}
              </MutationButton>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

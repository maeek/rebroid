'use client'

import { IconRefresh } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice, type NoticeTone } from '@/components/ui/notice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { ExternalDeviceRegistration } from './use-external-device-registration'
import type { ExternalTcpCheck } from '@/shared/contracts/external-device'

const tcpCheckNotices = {
  reachable: {
    tone: 'success',
    title: 'TCP port reachable',
    description: 'The broker can reach this port. Verify ADB after registration.'
  },
  not_allowed: {
    tone: 'warning',
    title: 'Endpoint not approved',
    description: 'An administrator must allow this address in the External ADB TCP allowlist.'
  },
  network_blocked: {
    tone: 'warning',
    title: 'Broker network is protected',
    description:
      'Use the phone’s Wi-Fi address. If it shares a LAN with the broker, configure that LAN as the broker’s device interface.'
  },
  refused: {
    tone: 'warning',
    title: 'Connection refused',
    description: 'Check that ADB is listening on this port.'
  },
  timed_out: {
    tone: 'warning',
    title: 'Connection timed out',
    description: 'Check the device address, network route, and firewall rules.'
  },
  unreachable: {
    tone: 'warning',
    title: 'Endpoint unreachable',
    description: 'Check that the device is online and reachable from the Rebroid host.'
  }
} satisfies Record<ExternalTcpCheck['status'], { tone: NoticeTone; title: string; description: string }>

/** Address, port and reachability check of a TCP registration. */
export function TcpEndpointFields({
  registration,
  canManageBroker
}: {
  registration: ExternalDeviceRegistration
  canManageBroker: boolean
}) {
  const { state, dispatch, addressInput, wirelessOpen, busy, checkTcp } = registration
  const { address, port, pending, tcpCheck } = state
  const canAllow = tcpCheck === 'not_allowed' && canManageBroker
  return (
    <fieldset
      disabled={wirelessOpen}
      hidden={wirelessOpen || state.showPairedSummary}
      className={wirelessOpen || state.showPairedSummary ? 'hidden' : 'grid gap-3'}
    >
      <div className='grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'>
        <FormField
          label='IP address'
          layout='vertical'
          required
          error={state.addressError || undefined}
        >
          <Input
            ref={addressInput}
            name='address'
            required
            autoComplete='off'
            spellCheck={false}
            placeholder='192.168.1.20…'
            value={address}
            readOnly={busy}
            onChange={event => dispatch({ type: 'edit-endpoint', address: event.target.value })}
          />
        </FormField>
        <FormField
          label='TCP port'
          layout='vertical'
          required
        >
          <Input
            name='port'
            type='number'
            required
            min={1}
            max={65535}
            autoComplete='off'
            value={port}
            readOnly={busy}
            onChange={event => dispatch({ type: 'edit-endpoint', port: event.target.value })}
          />
        </FormField>
      </div>
      <MutationButton
        type='button'
        variant='secondary'
        className='w-fit'
        pending={pending === 'check'}
        disabled={busy || !address.trim() || !port.trim()}
        pendingLabel='Checking…'
        onClick={() => void checkTcp()}
      >
        Check connection
      </MutationButton>
      {tcpCheck ? (
        <Notice
          {...tcpCheckNotices[tcpCheck]}
          description={
            canAllow
              ? `Allow TCP ports for this device address (${address.trim()}/32).`
              : tcpCheckNotices[tcpCheck].description
          }
          actions={
            canAllow ? (
              <MutationButton
                type='button'
                variant='secondary'
                pending={pending === 'allow'}
                pendingLabel='Allowing…'
                disabled={busy}
                onClick={() => void checkTcp(true)}
              >
                Allow this device address
              </MutationButton>
            ) : undefined
          }
        />
      ) : null}
      {state.tcpCheckError ? (
        <Notice
          tone='danger'
          title='Connection check unavailable'
          description={state.tcpCheckError}
        />
      ) : null}
    </fieldset>
  )
}

/** USB candidate scan and selection. */
export function UsbCandidateFields({ registration }: { registration: ExternalDeviceRegistration }) {
  const { state, dispatch, busy, scan } = registration
  const { candidates } = state
  return (
    <div className='grid gap-3'>
      <div className='grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end'>
        {candidates?.length ? (
          <FormField
            label='USB device'
            layout='vertical'
          >
            <Select
              value={state.candidateId}
              onValueChange={candidateId => dispatch({ type: 'select-candidate', candidateId })}
              disabled={busy}
            >
              <SelectTrigger className='w-full'>
                <SelectValue placeholder='Select a USB device' />
              </SelectTrigger>
              <SelectContent>
                {candidates.map(candidate => (
                  <SelectItem
                    key={candidate.candidateId}
                    value={candidate.candidateId}
                  >
                    {candidate.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        ) : (
          <div className='grid gap-1'>
            <p
              role='status'
              className='text-sm font-medium'
            >
              {candidates ? 'No USB devices found on approved ports.' : 'Find your phone'}
            </p>
            <p className='text-sm text-foreground-muted'>
              Plug your phone into an approved USB port on the Rebroid host and enable USB debugging.
            </p>
          </div>
        )}
        <MutationButton
          type='button'
          variant='secondary'
          className='w-fit'
          pending={state.pending === 'scan'}
          disabled={busy}
          pendingLabel='Checking…'
          onClick={() => void scan()}
        >
          <IconRefresh
            aria-hidden
            className='size-4'
          />
          {candidates ? 'Scan again' : 'Find USB devices'}
        </MutationButton>
      </div>
      {state.scanError ? <Notice tone='danger'>{state.scanError}</Notice> : null}
    </div>
  )
}

/** Footer links that switch between Wi-Fi pairing, a manual TCP address and USB. */
export function TransportLinks({
  registration,
  canConnect,
  canEnrollUsb
}: {
  registration: ExternalDeviceRegistration
  canConnect: boolean
  canEnrollUsb: boolean
}) {
  const { state, dispatch, wirelessOpen, busy } = registration
  if (!canConnect && !canEnrollUsb) return null
  return (
    <div className='mr-auto flex flex-wrap gap-1'>
      {canConnect && !wirelessOpen ? (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={busy}
          onClick={() => dispatch({ type: 'choose-transport', selection: 'wireless' })}
        >
          Pair over Wi-Fi
        </Button>
      ) : null}
      {state.selection !== 'tcp' ? (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={busy}
          onClick={() => dispatch({ type: 'choose-transport', selection: 'tcp' })}
        >
          Enter TCP address manually
        </Button>
      ) : null}
      {canEnrollUsb && state.selection !== 'usb' ? (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={busy}
          onClick={() => dispatch({ type: 'choose-transport', selection: 'usb' })}
        >
          Use USB
        </Button>
      ) : null}
    </div>
  )
}

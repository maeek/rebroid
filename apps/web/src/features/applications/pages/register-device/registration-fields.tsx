'use client'

import { IconRefresh } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice, type NoticeTone } from '@/components/ui/notice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { ExternalDeviceRegistration } from './use-external-device-registration'
import type { ExternalTcpCheck } from '@/shared/contracts/external-device'

const tcpCheckTones = {
  reachable: 'success',
  not_allowed: 'warning',
  network_blocked: 'warning',
  refused: 'warning',
  timed_out: 'warning',
  unreachable: 'warning'
} satisfies Record<ExternalTcpCheck['status'], NoticeTone>

/** Address, port and reachability check of a TCP registration. */
export function TcpEndpointFields({
  registration,
  canManageBroker
}: {
  registration: ExternalDeviceRegistration
  canManageBroker: boolean
}) {
  const t = useTranslations('applications.registerDevice')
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
          label={t('tcp.addressLabel')}
          layout='vertical'
          required
          error={state.addressInvalid ? t('errors.invalidEndpoint') : undefined}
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
          label={t('tcp.portLabel')}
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
        pendingLabel={t('tcp.checking')}
        onClick={() => void checkTcp()}
      >
        {t('tcp.check')}
      </MutationButton>
      {tcpCheck ? (
        <Notice
          tone={tcpCheckTones[tcpCheck]}
          title={t(`tcp.checks.${tcpCheck}.title`)}
          description={
            canAllow ? t('tcp.allowDescription', { address: address.trim() }) : t(`tcp.checks.${tcpCheck}.description`)
          }
          actions={
            canAllow ? (
              <MutationButton
                type='button'
                variant='secondary'
                pending={pending === 'allow'}
                pendingLabel={t('tcp.allowing')}
                disabled={busy}
                onClick={() => void checkTcp(true)}
              >
                {t('tcp.allow')}
              </MutationButton>
            ) : undefined
          }
        />
      ) : null}
      {state.tcpCheckError ? (
        <Notice
          tone='danger'
          title={t('tcp.checkUnavailable')}
          description={state.tcpCheckError}
        />
      ) : null}
    </fieldset>
  )
}

/** USB candidate scan and selection. */
export function UsbCandidateFields({ registration }: { registration: ExternalDeviceRegistration }) {
  const t = useTranslations('applications.registerDevice.usb')
  const { state, dispatch, busy, scan } = registration
  const { candidates } = state
  return (
    <div className='grid gap-3'>
      <div className='grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end'>
        {candidates?.length ? (
          <FormField
            label={t('label')}
            layout='vertical'
          >
            <Select
              value={state.candidateId}
              onValueChange={candidateId => dispatch({ type: 'select-candidate', candidateId })}
              disabled={busy}
            >
              <SelectTrigger className='w-full'>
                <SelectValue placeholder={t('placeholder')} />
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
              {candidates ? t('noneFound') : t('findPhone')}
            </p>
            <p className='text-sm text-foreground-muted'>{t('instructions')}</p>
          </div>
        )}
        <MutationButton
          type='button'
          variant='secondary'
          className='w-fit'
          pending={state.pending === 'scan'}
          disabled={busy}
          pendingLabel={t('checking')}
          onClick={() => void scan()}
        >
          <IconRefresh
            aria-hidden
            className='size-4'
          />
          {candidates ? t('scanAgain') : t('find')}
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
  const t = useTranslations('applications.registerDevice.transport')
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
          {t('wireless')}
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
          {t('tcp')}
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
          {t('usb')}
        </Button>
      ) : null}
    </div>
  )
}

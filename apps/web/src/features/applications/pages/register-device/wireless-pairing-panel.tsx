'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  isExternalAdbTcpEndpoint,
  type ExternalWirelessPairing,
  type ExternalWirelessPairingResult
} from '@rebroid/core/android/android-device'
import { useTranslations } from 'next-intl'
import { QRCodeSVG } from 'qrcode.react'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { sendBff } from '@/lib/http/bff'
import { allowExternalDeviceAddressAction } from '@/server/orchestrator/external-devices/broker-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'

function newQr() {
  const hex = (length: number) =>
    Array.from(crypto.getRandomValues(new Uint8Array(length)), byte => byte.toString(16).padStart(2, '0')).join('')
  return { method: 'qr' as const, service: 'studio-' + hex(12), password: hex(16), expires: Date.now() + 120_000 }
}

// A message from the pairing service is shown as received; the panel's own failures are translated when shown.
type PairingError = { message: string } | { kind: 'expired' | 'serviceUnreachable' }

const pair = (input: ExternalWirelessPairing, signal?: AbortSignal) =>
  sendBff<ExternalWirelessPairingResult>(externalDeviceBffPath + '/wireless-pair', input, 'POST', signal)

export function WirelessPairingPanel({
  canManageBroker,
  initialAddress,
  onPaired
}: {
  canManageBroker: boolean
  initialAddress: string
  onPaired: (host: string, port?: string) => void
}) {
  const t = useTranslations('applications.registerDevice.wireless')
  const [method, setMethod] = useState<'qr' | 'code'>('qr')
  const [qr, setQr] = useState(newQr)
  const [address, setAddress] = useState(initialAddress)
  const [port, setPort] = useState('')
  const [password, setPassword] = useState('')
  const [result, setResult] = useState<ExternalWirelessPairingResult>()
  const [failure, setFailure] = useState<PairingError>()
  let error = ''
  if (failure) error = 'kind' in failure ? t(failure.kind) : failure.message
  const setError = (message: string) => setFailure(message ? { message } : undefined)
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  const endpoint = address.trim() + ':' + port
  const manual = useRef<AbortController | null>(null)
  useEffect(() => () => manual.current?.abort(), [])
  const receive = (response: ExternalWirelessPairingResult) => {
    if (response.status === 'paired' && response.pairingEndpoint) {
      onPaired(response.pairingEndpoint.split(':')[0], response.connectionEndpoint?.split(':')[1])
    } else setResult(response)
  }
  const receiveQr = useEffectEvent(receive)
  useEffect(() => {
    if (method !== 'qr') return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      if (Date.now() >= qr.expires) {
        setFailure({ kind: 'expired' })
        return
      }
      try {
        const response = await pair({ method: 'qr', service: qr.service, password: qr.password }, controller.signal)
        if (controller.signal.aborted) return
        receiveQr(response)
        if (response.status === 'waiting' || response.status === 'busy') timer = setTimeout(() => void poll(), 2000)
      } catch (cause) {
        if (controller.signal.aborted) return
        setResult(undefined)
        setFailure(cause instanceof ActionResultError ? { message: cause.message } : { kind: 'serviceUnreachable' })
      }
    }
    void poll()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [method, qr, retry])

  const submitCode = async () => {
    setBusy(true)
    setError('')
    setResult(undefined)
    const controller = new AbortController()
    manual.current = controller
    try {
      const response = await pair({ method: 'code', endpoint, password }, controller.signal)
      if (!controller.signal.aborted) receive(response)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('pairFailed'))
    } finally {
      setBusy(false)
    }
  }
  const allow = async (target: string) => {
    setBusy(true)
    setError('')
    const controller = new AbortController()
    manual.current = controller
    try {
      unwrapActionResult(await allowExternalDeviceAddressAction(target))
      if (controller.signal.aborted) return
      setResult(undefined)
      if (method === 'qr') setRetry(n => n + 1)
      else await submitCode()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('allowFailed'))
    } finally {
      setBusy(false)
    }
  }
  const clearResult = () => {
    setError('')
    setResult(undefined)
  }
  return (
    <section
      aria-label={t('sectionLabel')}
      className='grid gap-3'
    >
      <h3 className='text-base font-medium'>{t('title')}</h3>
      <div
        role='group'
        aria-label={t('methodLabel')}
        className='flex w-fit gap-1 rounded-control bg-surface-band p-1'
      >
        <Button
          type='button'
          size='sm'
          variant={method === 'qr' ? 'secondary' : 'ghost'}
          aria-pressed={method === 'qr'}
          disabled={busy}
          onClick={() => {
            if (method !== 'qr') {
              clearResult()
              setQr(newQr())
              setMethod('qr')
            }
          }}
        >
          {t('qr')}
        </Button>
        <Button
          type='button'
          size='sm'
          variant={method === 'code' ? 'secondary' : 'ghost'}
          aria-pressed={method === 'code'}
          disabled={busy}
          onClick={() => {
            clearResult()
            setMethod('code')
          }}
        >
          {t('code')}
        </Button>
      </div>
      {method === 'qr' ? (
        <>
          <div className='flex flex-col items-center gap-4 sm:flex-row'>
            <QRCodeSVG
              value={`WIFI:T:ADB;S:${qr.service};P:${qr.password};;`}
              size={192}
              marginSize={4}
              title={t('qrTitle')}
              className='shrink-0 rounded-control'
            />
            <div className='grid gap-2'>
              <p className='text-sm'>{t.rich('qrOpenSettings', { strong: chunks => <strong>{chunks}</strong> })}</p>
              <p className='text-sm'>{t.rich('qrScan', { strong: chunks => <strong>{chunks}</strong> })}</p>
              <p className='text-sm text-foreground-muted'>{t('qrStalls')}</p>
              <Button
                type='button'
                size='sm'
                variant='ghost'
                className='w-fit'
                onClick={() => {
                  clearResult()
                  setQr(newQr())
                }}
              >
                {t('refreshQr')}
              </Button>
            </div>
          </div>
        </>
      ) : (
        <>
          <p className='text-sm'>{t('codeInstructions')}</p>
          <div className='grid gap-3 sm:grid-cols-3'>
            <FormField
              label={t('addressLabel')}
              layout='vertical'
            >
              <Input
                value={address}
                disabled={busy}
                onChange={e => {
                  clearResult()
                  setAddress(e.target.value)
                }}
              />
            </FormField>
            <FormField
              label={t('portLabel')}
              layout='vertical'
            >
              <Input
                inputMode='numeric'
                value={port}
                disabled={busy}
                onChange={e => {
                  clearResult()
                  setPort(e.target.value)
                }}
              />
            </FormField>
            <FormField
              label={t('codeLabel')}
              layout='vertical'
            >
              <Input
                inputMode='numeric'
                autoComplete='off'
                type='password'
                maxLength={6}
                value={password}
                disabled={busy}
                onChange={e => {
                  clearResult()
                  setPassword(e.target.value)
                }}
              />
            </FormField>
          </div>
          <MutationButton
            type='button'
            className='w-fit'
            pending={busy}
            pendingLabel={t('pairing')}
            disabled={busy || !isExternalAdbTcpEndpoint(endpoint) || !/^[0-9]{6}$/.test(password)}
            onClick={() => void submitCode()}
          >
            {t('pair')}
          </MutationButton>
        </>
      )}
      {result?.status === 'waiting' && !error ? (
        <p
          role='status'
          className='text-sm text-foreground-muted'
        >
          {t('status.waiting')}
        </p>
      ) : null}
      {result && result.status !== 'paired' && result.status !== 'waiting' ? (
        <Notice
          tone='warning'
          description={
            result.status === 'not_allowed' && result.pairingEndpoint
              ? t('needsApproval', { host: result.pairingEndpoint.split(':')[0] })
              : t(`status.${result.status}`)
          }
          actions={
            canManageBroker && result.status === 'not_allowed' && result.pairingEndpoint ? (
              <Button
                type='button'
                variant='secondary'
                disabled={busy}
                onClick={() => void allow(result.pairingEndpoint!)}
              >
                {t('allow')}
              </Button>
            ) : undefined
          }
        />
      ) : null}
      {error ? (
        <Notice
          tone='danger'
          actions={
            method === 'qr' && !(failure && 'kind' in failure && failure.kind === 'expired') ? (
              <Button
                type='button'
                variant='secondary'
                onClick={() => {
                  clearResult()
                  setRetry(n => n + 1)
                }}
              >
                {t('retryDiscovery')}
              </Button>
            ) : undefined
          }
        >
          {error}
        </Notice>
      ) : null}
    </section>
  )
}

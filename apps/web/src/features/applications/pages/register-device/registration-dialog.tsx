'use client'

import { useRef, useState } from 'react'
import { isExternalAdbTcpEndpoint } from '@rebroid/android-application-core/android-device'
import { IconRefresh } from '@tabler/icons-react'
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
import { Notice, type NoticeTone } from '@/components/ui/notice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { getBff, sendBff } from '@/lib/http/bff'
import { allowExternalDeviceAddressAction } from '@/server/orchestrator/external-devices/broker-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { externalDeviceBffPath } from '@/shared/contracts/external-device'
import { isApplicationId } from '@/shared/model/application-id'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { WirelessPairingPanel } from './wireless-pairing-panel'
import type { ExternalDevice, ExternalTcpCheck, ExternalUsbCandidate } from '@/shared/contracts/external-device'

const defaultTcpPort = '5555'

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
  const [selection, setTransport] = useState<'usb' | 'tcp' | 'wireless'>(canConnect ? 'wireless' : 'tcp')
  const transport = selection === 'usb' && canEnrollUsb ? 'usb' : 'tcp'
  const wirelessOpen = selection === 'wireless' && canConnect
  const [address, setAddress] = useState('')
  const [port, setPort] = useState(defaultTcpPort)
  const endpoint = `${address.trim()}:${port.trim()}`
  const [addressError, setAddressError] = useState('')
  const addressInput = useRef<HTMLInputElement>(null)
  const [candidates, setCandidates] = useState<ExternalUsbCandidate[]>()
  const [candidateId, setCandidateId] = useState('')
  const [pending, setPending] = useState<'scan' | 'check' | 'allow' | 'register'>()
  const [pairingFeedback, setPairingFeedback] = useState('')
  const [showPairedSummary, setShowPairedSummary] = useState(false)
  const [scanError, setScanError] = useState('')
  const [tcpCheck, setTcpCheck] = useState<ExternalTcpCheck['status']>()
  const [tcpCheckError, setTcpCheckError] = useState('')
  const [error, setError] = useState('')

  const validateTcpEndpoint = () => {
    if (isExternalAdbTcpEndpoint(endpoint)) return true
    setAddressError('Enter an IPv4 address and a port from 1 to 65535.')
    addressInput.current?.focus()
    return false
  }

  const checkTcp = async (allow = false) => {
    if (pending || !validateTcpEndpoint()) return
    setPending(allow ? 'allow' : 'check')
    if (!allow) setTcpCheck(undefined)
    setTcpCheckError('')
    try {
      if (allow) unwrapActionResult(await allowExternalDeviceAddressAction(endpoint))
      const result = await sendBff<ExternalTcpCheck>(`${externalDeviceBffPath}/tcp-check`, { endpoint })
      setTcpCheck(result.status)
    } catch (cause) {
      setTcpCheckError(cause instanceof Error ? cause.message : 'Try checking the connection again.')
    } finally {
      setPending(undefined)
    }
  }

  const scan = async () => {
    if (pending) return
    setPending('scan')
    setScanError('')
    try {
      const rows = await getBff<ExternalUsbCandidate[]>(`${externalDeviceBffPath}/candidates`)
      setCandidates(rows)
      setCandidateId('')
    } catch (cause) {
      setScanError(cause instanceof Error ? cause.message : 'Could not check USB devices.')
    } finally {
      setPending(undefined)
    }
  }

  const register = async (form: HTMLFormElement) => {
    if (pending || wirelessOpen || (transport === 'usb' && !candidateId)) return
    if (transport === 'tcp' && !validateTcpEndpoint()) return
    setPending('register')
    setError('')
    const values = new FormData(form)
    try {
      const device = await sendBff<ExternalDevice>(externalDeviceBffPath, {
        name: values.get('name'),
        transport,
        ...(transport === 'usb' ? { candidateId } : { endpoint })
      })
      if (device.kind !== 'external' || !isApplicationId(device.id))
        throw new Error('Rebroid could not confirm the new device registration.')
      onRegistered(device)
      form.reset()
      setCandidateId('')
      setCandidates(undefined)
    } catch (cause) {
      if (cause instanceof ActionResultError && cause.failure.code === 'external_endpoint_not_allowed') {
        setShowPairedSummary(false)
        setTcpCheck('not_allowed')
      } else setError(cause instanceof Error ? cause.message : 'Could not register the device.')
    } finally {
      setPending(undefined)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen, event) => {
        if (nextOpen) return
        if (pending) {
          event.cancel()
          return
        }
        onClose()
      }}
      onOpenChangeComplete={nextOpen => {
        if (nextOpen) return
        setPairingFeedback('')
        setShowPairedSummary(false)
        setTransport(canConnect ? 'wireless' : 'tcp')
        setAddress('')
        setPort(defaultTcpPort)
        setAddressError('')
        setCandidates(undefined)
        setCandidateId('')
        setScanError('')
        setTcpCheck(undefined)
        setTcpCheckError('')
        setError('')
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
            void register(event.currentTarget)
          }}
        >
          {transport === 'tcp' ? (
            <div className='grid gap-3'>
              {open && wirelessOpen && canConnect ? (
                <WirelessPairingPanel
                  canManageBroker={canManageBroker}
                  initialAddress={address}
                  onPaired={(host, connectionPort) => {
                    setAddress(host)
                    setPort(connectionPort ?? '')
                    setAddressError('')
                    setTcpCheck(undefined)
                    setTcpCheckError('')
                    setError('')
                    setTransport('tcp')
                    setShowPairedSummary(Boolean(connectionPort))
                    setPairingFeedback(
                      connectionPort
                        ? `Paired with ${host}:${connectionPort}.`
                        : `Paired with ${host}. Enter the connection port on the main Wireless debugging screen.`
                    )
                  }}
                />
              ) : null}
              {pairingFeedback && !wirelessOpen ? (
                <Notice
                  tone='success'
                  description={pairingFeedback}
                  actions={
                    showPairedSummary ? (
                      <Button
                        type='button'
                        size='sm'
                        variant='ghost'
                        onClick={() => {
                          setShowPairedSummary(false)
                          setPairingFeedback('')
                        }}
                      >
                        Edit address
                      </Button>
                    ) : undefined
                  }
                />
              ) : null}
              <fieldset
                disabled={wirelessOpen}
                hidden={wirelessOpen || showPairedSummary}
                className={wirelessOpen || showPairedSummary ? 'hidden' : 'grid gap-3'}
              >
                <div className='grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'>
                  <FormField
                    label='IP address'
                    layout='vertical'
                    required
                    error={addressError || undefined}
                  >
                    <Input
                      ref={addressInput}
                      name='address'
                      required
                      autoComplete='off'
                      spellCheck={false}
                      placeholder='192.168.1.20…'
                      value={address}
                      readOnly={Boolean(pending)}
                      onChange={event => {
                        setAddress(event.target.value)
                        setAddressError('')
                        setTcpCheck(undefined)
                        setTcpCheckError('')
                      }}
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
                      readOnly={Boolean(pending)}
                      onChange={event => {
                        setPort(event.target.value)
                        setAddressError('')
                        setTcpCheck(undefined)
                        setTcpCheckError('')
                      }}
                    />
                  </FormField>
                </div>
                <MutationButton
                  type='button'
                  variant='secondary'
                  className='w-fit'
                  pending={pending === 'check'}
                  disabled={Boolean(pending) || !address.trim() || !port.trim()}
                  pendingLabel='Checking…'
                  onClick={() => void checkTcp()}
                >
                  Check connection
                </MutationButton>
                {tcpCheck ? (
                  <Notice
                    {...tcpCheckNotices[tcpCheck]}
                    description={
                      tcpCheck === 'not_allowed' && canManageBroker
                        ? `Allow TCP ports for this device address (${address.trim()}/32).`
                        : tcpCheckNotices[tcpCheck].description
                    }
                    actions={
                      tcpCheck === 'not_allowed' && canManageBroker ? (
                        <MutationButton
                          type='button'
                          variant='secondary'
                          pending={pending === 'allow'}
                          pendingLabel='Allowing…'
                          disabled={Boolean(pending)}
                          onClick={() => void checkTcp(true)}
                        >
                          Allow this device address
                        </MutationButton>
                      ) : undefined
                    }
                  />
                ) : null}
                {tcpCheckError ? (
                  <Notice
                    tone='danger'
                    title='Connection check unavailable'
                    description={tcpCheckError}
                  />
                ) : null}
              </fieldset>
            </div>
          ) : (
            <div className='grid gap-3'>
              <div className='grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end'>
                {candidates?.length ? (
                  <FormField
                    label='USB device'
                    layout='vertical'
                  >
                    <Select
                      value={candidateId}
                      onValueChange={setCandidateId}
                      disabled={Boolean(pending)}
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
                  pending={pending === 'scan'}
                  disabled={Boolean(pending)}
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
              {scanError ? <Notice tone='danger'>{scanError}</Notice> : null}
            </div>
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
          {error ? <Notice tone='danger'>{error}</Notice> : null}
          <DialogFooter className='border-t border-surface-border pt-3'>
            {(canConnect || canEnrollUsb) && (
              <div className='mr-auto flex flex-wrap gap-1'>
                {canConnect && !wirelessOpen ? (
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    disabled={Boolean(pending)}
                    onClick={() => {
                      setTransport('wireless')
                      setPairingFeedback('')
                      setError('')
                    }}
                  >
                    Pair over Wi-Fi
                  </Button>
                ) : null}
                {selection !== 'tcp' ? (
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    disabled={Boolean(pending)}
                    onClick={() => {
                      setTransport('tcp')
                      setShowPairedSummary(false)
                      setPairingFeedback('')
                      setError('')
                    }}
                  >
                    Enter TCP address manually
                  </Button>
                ) : null}
                {canEnrollUsb && selection !== 'usb' ? (
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    disabled={Boolean(pending)}
                    onClick={() => {
                      setTransport('usb')
                      setError('')
                    }}
                  >
                    Use USB
                  </Button>
                ) : null}
              </div>
            )}
            <DialogClose asChild>
              <Button
                type='button'
                variant='secondary'
                disabled={Boolean(pending)}
              >
                Cancel
              </Button>
            </DialogClose>
            {!wirelessOpen && (
              <MutationButton
                type='submit'
                pending={pending === 'register'}
                disabled={
                  Boolean(pending) ||
                  (transport === 'tcp' &&
                    (wirelessOpen || tcpCheck === 'not_allowed' || tcpCheck === 'network_blocked')) ||
                  (transport === 'usb' && !candidateId)
                }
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

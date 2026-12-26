'use client'

import { useState } from 'react'
import {
  isRemoteDesktopHost,
  remoteDesktopLimits,
  remoteDesktopPorts,
  remoteDesktopProtocols,
  type RemoteDesktopProtocol
} from '@rebroid/core/contracts/remote-desktop-values'
import { displayNameLength } from '@rebroid/core/text/input-limits'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useFailureText } from '@/hooks/use-failure-text'
import { sendBff } from '@/lib/http/bff'
import { ConnectionAccessFields } from '@/shared/ui/connection-access/connection-access-fields'
import { useConnectionAccess } from '@/shared/ui/connection-access/use-connection-access'
import { connectionsRoute, machineConnectionsQuery } from './use-machine-connections'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'
import type {
  MachineConnection,
  MachineConnections,
  SaveMachineConnection
} from '@rebroid/core/virtual-machines/connections'

/** The names of the protocols are the same in every language. */
export const protocolNames: Record<RemoteDesktopProtocol, string> = { rdp: 'RDP', vnc: 'VNC', ssh: 'SSH' }

const protocolOptions = remoteDesktopProtocols.map(value => ({ value, label: protocolNames[value] }))

export type ConnectionFormProps = {
  hostId: string
  uuid: string
  hostKind: HostReadStatus['kind']
  /** What the host and the stream relay can reach. */
  reach: Pick<MachineConnections, 'typedAddresses' | 'foundAddresses'>
  /** Whether the account may enter an address. */
  mayType: boolean
  /** The connection to change, or null for a new one. */
  connection: MachineConnection | null
}

/** Adds a connection to a machine, or changes one. It mounts per edit, so the draft starts from what is stored then. */
export const ConnectionDialog = ({ onClosed, ...form }: ConnectionFormProps & { onClosed: () => void }) => {
  const [open, setOpen] = useState(true)
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={next => {
        if (!next) onClosed()
      }}
    >
      <ResponsiveDialogContent dialogClassName='max-w-md'>
        <ResponsiveDialogBody>
          <ConnectionForm
            {...form}
            close={() => setOpen(false)}
          />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

const isPort = (value: string) => /^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65_535

const ConnectionForm = ({
  hostId,
  uuid,
  hostKind,
  reach,
  mayType,
  connection,
  close
}: ConnectionFormProps & { close: () => void }) => {
  const t = useTranslations('virtualMachines.console.connections')
  const failure = useFailureText()
  const queryClient = useQueryClient()
  const [protocol, setProtocol] = useState<RemoteDesktopProtocol>(connection?.protocol ?? 'ssh')
  /** Null follows the protocol until something is typed. */
  const [typedPort, setTypedPort] = useState<string | null>(connection ? String(connection.port) : null)
  const [typedName, setTypedName] = useState<string | null>(connection?.name ?? null)
  const [address, setAddress] = useState(connection?.host ?? '')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()

  const port = typedPort ?? String(remoteDesktopPorts[protocol])
  const name = typedName ?? protocolNames[protocol]
  const host = address.trim() || null
  const access = useConnectionAccess(connection ?? undefined, { protocol, name: name.trim() })
  const target: Pick<SaveMachineConnection, 'name' | 'protocol' | 'port' | 'host'> = {
    name: name.trim(),
    protocol,
    port: Number(port),
    host
  }

  const findsAddress = reach.foundAddresses === 'available'
  const takesAddress = reach.typedAddresses && mayType
  /** Someone else entered the address, and only who may enter one can point it elsewhere. */
  const fixedTarget = Boolean(connection?.host) && !mayType
  const sameTarget =
    connection !== null &&
    connection.protocol === target.protocol &&
    connection.port === target.port &&
    connection.host === target.host
  // The machine's own RDP needs no connection: the switch offers it already.
  const isOwnRdp = protocol === 'rdp' && host === null && target.port === remoteDesktopPorts.rdp

  const nameError =
    target.name.length > 0 && target.name.length < displayNameLength.min
      ? t('form.nameTooShort', { min: String(displayNameLength.min) })
      : undefined
  const portError = port !== '' && !isPort(port) ? t('form.portInvalid') : undefined
  const addressError = host !== null && !isRemoteDesktopHost(host) ? t('form.addressInvalid') : undefined
  const reachable = host === null ? findsAddress : takesAddress
  const canSubmit =
    target.name.length >= displayNameLength.min &&
    isPort(port) &&
    !addressError &&
    access.invalid.length === 0 &&
    (sameTarget || (reachable && !isOwnRdp))

  /** What an empty address does here, and why one cannot be entered. */
  const foundText = () => {
    if (findsAddress) return t('form.addressFound')
    if (reach.foundAddresses === 'agent-update-needed') return t('form.addressAgentOutdated')
    return t(hostKind === 'ssh' ? 'form.addressSshHost' : 'form.addressNotFound')
  }
  const typedText = () => {
    if (!reach.typedAddresses) return t('form.addressNoRelay')
    return mayType ? null : t('form.addressNoPermission')
  }

  const save = async () => {
    if (!canSubmit || pending) return
    setPending(true)
    setError(undefined)
    try {
      const route = connectionsRoute(hostId, uuid)
      const draft: SaveMachineConnection = { ...target, ...(await access.save()) }
      if (connection) await sendBff(`${route}/${encodeURIComponent(connection.id)}`, draft, 'PATCH')
      else await sendBff(route, draft)
      await queryClient.invalidateQueries({ queryKey: machineConnectionsQuery(hostId, uuid).queryKey })
      close()
    } catch (caught) {
      setError(failure.message(caught))
    } finally {
      setPending(false)
    }
  }

  return (
    <form
      className='grid gap-4'
      noValidate
      onSubmit={event => {
        event.preventDefault()
        void save()
      }}
    >
      <DialogHeader>
        <ResponsiveDialogTitle>{t(connection ? 'form.editTitle' : 'form.addTitle')}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          {t(connection ? 'form.editDescription' : 'form.addDescription')}
        </ResponsiveDialogDescription>
      </DialogHeader>
      <FormField
        layout='vertical'
        label={t('form.protocol')}
      >
        <SegmentedControl
          aria-label={t('form.protocol')}
          value={protocol}
          options={protocolOptions}
          disabled={pending || fixedTarget}
          onValueChange={setProtocol}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('form.port')}
        error={portError}
      >
        <Input
          type='number'
          inputMode='numeric'
          min={1}
          max={65_535}
          disabled={pending || fixedTarget}
          value={port}
          onChange={event => setTypedPort(event.target.value)}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t(findsAddress ? 'form.addressOptional' : 'form.address')}
        description={[foundText(), typedText()].filter(Boolean).join(' ')}
        error={addressError}
      >
        <Input
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          maxLength={remoteDesktopLimits.host}
          disabled={pending || fixedTarget || !takesAddress}
          value={address}
          onChange={event => setAddress(event.target.value)}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={t('form.name')}
        error={nameError}
      >
        <Input
          autoComplete='off'
          maxLength={displayNameLength.max}
          disabled={pending}
          value={name}
          onChange={event => setTypedName(event.target.value)}
        />
      </FormField>
      <ConnectionAccessFields
        access={access}
        invalid={[]}
        protocol={protocol}
        connectionName={target.name}
        disabled={pending}
      />
      {isOwnRdp && !sameTarget ? (
        <Notice
          tone='info'
          title={t('form.ownRdp')}
        />
      ) : null}
      {error ? (
        <Notice
          tone='danger'
          title={t(connection ? 'form.changeFailed' : 'form.addFailed')}
          description={error}
        />
      ) : null}
      <DialogActions
        submitLabel={t(connection ? 'form.save' : 'add')}
        pendingLabel={t('form.saving')}
        pending={pending}
        disabled={!canSubmit}
      />
    </form>
  )
}

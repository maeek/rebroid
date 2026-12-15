'use client'

import { useRef, useState } from 'react'
import {
  isExternalAdbTcpAllowlistEntry,
  isExternalAdbTcpNetwork,
  maxExternalAdbTcpEndpoints
} from '@rebroid/core/android/android-device'
import { IconEdit, IconPlus } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import {
  readExternalTcpPolicyAction,
  updateExternalTcpPolicyAction
} from '@/server/orchestrator/external-devices/broker-actions'
import { IpRangeBulkEditDialog } from '@/shared/ui/network/ip-range-bulk-edit-dialog'
import { IpRangeAddField, IpRangeList, IpRangeListItem } from '@/shared/ui/network/ip-range-list'
import { StateView } from '@/shared/ui/state-view'
import type { ExternalTcpPolicy } from '@/shared/contracts/external-device'

const deploymentListNote = 'This change saves the list in Rebroid and replaces the deployment defaults.'
const networkError = 'Enter an IPv4 CIDR with a network address, such as 10.20.0.0/24.'

/** Why the list could not be saved, and what to do now that the section shows the newer saved list. */
const conflictMessage = {
  add: 'Someone else changed the allowlist. The list below is now up to date; allow the network again.',
  remove: 'Someone else changed the allowlist. The list below is now up to date; remove the entry again if needed.',
  text: 'Someone else changed the allowlist while you were editing. Saving again replaces their changes with this text.'
}

type SaveKind = 'add' | 'remove' | 'text'

export const AllowedEndpointsSection = ({ initialPolicy }: { initialPolicy?: ExternalTcpPolicy }) => {
  const [policy, setPolicy] = useState(initialPolicy)
  const [removing, setRemoving] = useState<string | null>(null)
  const [entry, setEntry] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [removeError, setRemoveError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [pending, setPending] = useState<SaveKind>()
  const [editingText, setEditingText] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const removeTrigger = useRef<HTMLButtonElement | null>(null)
  const fromDeployment = policy?.revision === 0

  /** Reads the saved list again after another administrator saved a newer revision. */
  const reloadPolicy = async () => {
    const latest = await readExternalTcpPolicyAction().catch(() => null)
    if (latest?.ok) setPolicy(latest.data)
    return Boolean(latest?.ok)
  }

  /** Saves the whole list. Returns an error message, or nothing when it was saved. */
  const save = async (kind: SaveKind, endpoints: string[], success: string) => {
    if (!policy || pending) return 'Wait for the current change to finish.'
    setPending(kind)
    setFeedback('')
    try {
      const result = await updateExternalTcpPolicyAction({ revision: policy.revision, endpoints })
      if (!result.ok) {
        if (result.error.code === 'conflict' && (await reloadPolicy())) return conflictMessage[kind]
        return `${result.error.message} Reference ${result.requestId}.`
      }
      setPolicy(result.data)
      setFeedback(success)
      if (kind === 'add') setEntry('')
      setRemoving(null)
      return undefined
    } catch {
      return 'Could not update the allowlist. Try again.'
    } finally {
      setPending(undefined)
    }
  }

  const saveFromField = async (kind: 'add' | 'remove', endpoints: string[], success: string) => {
    const reportError = kind === 'add' ? setFieldError : setRemoveError
    reportError('')
    reportError((await save(kind, endpoints, success)) ?? '')
  }

  /** Accepts CIDR networks, and keeps single address:port entries that are already allowed. */
  const textEntryError = (value: string) =>
    isExternalAdbTcpNetwork(value) || (policy?.endpoints.includes(value) && isExternalAdbTcpAllowlistEntry(value))
      ? undefined
      : networkError

  const allowNetwork = () => {
    if (!policy || pending) return
    const network = entry.trim()
    let error = ''
    if (!isExternalAdbTcpNetwork(network)) error = networkError
    else if (policy.endpoints.includes(network)) error = 'This network is already allowed.'
    else if (policy.endpoints.length >= maxExternalAdbTcpEndpoints)
      error = `You can add up to ${maxExternalAdbTcpEndpoints} allowlist entries.`
    if (error) {
      setFieldError(error)
      input.current?.focus()
      return
    }
    void saveFromField('add', [...policy.endpoints, network], `${network} allowed.`)
  }

  return (
    <>
      <Section
        surface='panel'
        aria-label='TCP allowlist'
        title={
          <span
            id='allowed-endpoints'
            className='scroll-mt-6'
          >
            TCP allowlist
          </span>
        }
        description='Devices on these networks can connect over TCP ADB. Enrollment still needs permission.'
        actions={
          policy ? (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              disabled={Boolean(pending)}
              onClick={() => setEditingText(true)}
            >
              <IconEdit aria-hidden />
              Edit as text
            </Button>
          ) : undefined
        }
        contentClassName='gap-4'
      >
        {policy ? (
          <IpRangeAddField
            label='IPv4 CIDR range'
            placeholder='10.20.0.0/24'
            description={
              <>
                Any TCP port in the range is allowed. Use /32 for a single address.
                {fromDeployment ? ` ${deploymentListNote}` : null}
              </>
            }
            inputRef={input}
            value={entry}
            error={fieldError || undefined}
            readOnly={pending === 'add'}
            onValueChange={value => {
              setEntry(value)
              setFieldError('')
            }}
            onAdd={allowNetwork}
            action={
              <MutationButton
                type='button'
                pending={pending === 'add'}
                pendingLabel='Allowing…'
                disabled={Boolean(pending)}
                onClick={allowNetwork}
              >
                <IconPlus aria-hidden />
                Allow network
              </MutationButton>
            }
          />
        ) : (
          <div className='flex gap-2'>
            <Skeleton className='h-9 flex-1 rounded-control' />
            <Skeleton className='h-9 w-36 rounded-full' />
          </div>
        )}
        {policy ? null : <Skeleton className='h-12 w-full rounded-control' />}
        {policy?.endpoints.length ? (
          <IpRangeList label='TCP allowlist'>
            {policy.endpoints.map(endpoint => (
              <IpRangeListItem
                key={endpoint}
                cidr={endpoint}
                disabled={Boolean(pending)}
                onRemove={trigger => {
                  removeTrigger.current = trigger
                  setRemoveError('')
                  setRemoving(endpoint)
                }}
              />
            ))}
          </IpRangeList>
        ) : null}
        {policy && !policy.endpoints.length ? (
          <StateView
            kind='empty'
            title='No addresses are allowed yet.'
            description='Allow a network so devices on it can connect over TCP ADB.'
          />
        ) : null}
        <p
          role='status'
          className='sr-only'
        >
          {feedback}
        </p>
      </Section>
      <ConfirmMutationDialog
        title='Remove TCP access?'
        description={
          <>
            Remove <code translate='no'>{removing}</code> from the allowlist? Devices that lose TCP access will
            disconnect.
          </>
        }
        confirmLabel='Remove access'
        pendingLabel='Removing…'
        pending={pending === 'remove'}
        open={removing !== null}
        error={removeError}
        finalFocus={() => (removeTrigger.current?.isConnected ? removeTrigger.current : input.current)}
        onOpenChange={open => {
          if (!open) setRemoving(null)
        }}
        onConfirm={() => {
          if (policy && removing)
            void saveFromField(
              'remove',
              policy.endpoints.filter(endpoint => endpoint !== removing),
              `${removing} removed from the allowlist.`
            )
        }}
      >
        {fromDeployment ? <p className='text-sm text-foreground-muted'>{deploymentListNote}</p> : null}
      </ConfirmMutationDialog>
      <IpRangeBulkEditDialog
        open={editingText}
        title='Edit TCP allowlist'
        description='Saving replaces the whole allowlist. Devices on networks you remove will disconnect.'
        entries={policy?.endpoints ?? []}
        placeholder={'10.20.0.0/24\n192.168.1.15/32'}
        validate={textEntryError}
        maxEntries={maxExternalAdbTcpEndpoints}
        onSave={async endpoints => {
          const count = endpoints.length
          return save('text', endpoints, `Allowlist saved with ${count} ${count === 1 ? 'entry' : 'entries'}.`)
        }}
        onOpenChange={setEditingText}
      >
        {fromDeployment ? <p className='text-sm text-foreground-muted'>{deploymentListNote}</p> : null}
      </IpRangeBulkEditDialog>
    </>
  )
}

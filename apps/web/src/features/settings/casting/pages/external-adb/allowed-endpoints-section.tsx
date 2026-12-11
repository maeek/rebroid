'use client'

import { useRef, useState } from 'react'
import { isExternalAdbTcpNetwork, maxExternalAdbTcpEndpoints } from '@rebroid/android-application-core/android-device'
import { IconPlus } from '@tabler/icons-react'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { updateExternalTcpPolicyAction } from '@/server/orchestrator/external-devices/broker-actions'
import { IpRangeAddField, IpRangeList, IpRangeListItem } from '@/shared/ui/network/ip-range-list'
import type { ExternalTcpPolicy } from '@/shared/contracts/external-device'

const deploymentListNote = 'This change saves the list in Rebroid and replaces the deployment defaults.'

export const AllowedEndpointsSection = ({ initialPolicy }: { initialPolicy?: ExternalTcpPolicy }) => {
  const [policy, setPolicy] = useState(initialPolicy)
  const [removing, setRemoving] = useState<string | null>(null)
  const [entry, setEntry] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [removeError, setRemoveError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [pending, setPending] = useState<'add' | 'remove'>()
  const input = useRef<HTMLInputElement>(null)
  const removeTrigger = useRef<HTMLButtonElement | null>(null)
  const fromDeployment = policy?.revision === 0

  const save = async (kind: 'add' | 'remove', endpoints: string[], success: string) => {
    if (!policy || pending) return
    const reportError = kind === 'add' ? setFieldError : setRemoveError
    setPending(kind)
    reportError('')
    setFeedback('')
    try {
      const result = await updateExternalTcpPolicyAction({ revision: policy.revision, endpoints })
      if (!result.ok) {
        reportError(`${result.error.message} Reference ${result.requestId}.`)
        return
      }
      setPolicy(result.data)
      setFeedback(success)
      if (kind === 'add') setEntry('')
      setRemoving(null)
    } catch {
      reportError('Could not update the allowlist. Try again.')
    } finally {
      setPending(undefined)
    }
  }

  const allowNetwork = () => {
    if (!policy || pending) return
    const network = entry.trim()
    let error = ''
    if (!isExternalAdbTcpNetwork(network)) error = 'Enter an IPv4 CIDR with a network address, such as 10.20.0.0/24.'
    else if (policy.endpoints.includes(network)) error = 'This network is already allowed.'
    else if (policy.endpoints.length >= maxExternalAdbTcpEndpoints)
      error = `You can add up to ${maxExternalAdbTcpEndpoints} allowlist entries.`
    if (error) {
      setFieldError(error)
      input.current?.focus()
      return
    }
    void save('add', [...policy.endpoints, network], `${network} allowed.`)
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
          <div className='grid gap-1 rounded-control border border-dashed border-surface-border/70 px-4 py-5 text-center'>
            <p className='text-sm font-medium'>No addresses are allowed yet.</p>
            <p className='text-xs text-foreground-muted touch:text-sm'>
              Allow a network so devices on it can connect over TCP ADB.
            </p>
          </div>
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
            void save(
              'remove',
              policy.endpoints.filter(endpoint => endpoint !== removing),
              `${removing} removed from the allowlist.`
            )
        }}
      >
        {fromDeployment ? <p className='text-sm text-foreground-muted'>{deploymentListNote}</p> : null}
      </ConfirmMutationDialog>
    </>
  )
}

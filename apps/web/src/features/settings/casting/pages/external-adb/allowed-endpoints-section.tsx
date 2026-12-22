'use client'

import { useRef, useState } from 'react'
import {
  isExternalAdbTcpAllowlistEntry,
  isExternalAdbTcpNetwork,
  maxExternalAdbTcpEndpoints
} from '@rebroid/core/android/android-device'
import { IconEdit, IconPlus, IconShieldCheck } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import {
  readExternalTcpPolicyAction,
  updateExternalTcpPolicyAction
} from '@/server/orchestrator/external-devices/broker-actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { IpRangeBulkEditDialog } from '@/shared/ui/network/ip-range-bulk-edit-dialog'
import { IpRangeAddField, IpRangeList, IpRangeListItem } from '@/shared/ui/network/ip-range-list'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { StateView } from '@/shared/ui/state-view'
import type { ExternalTcpPolicy } from '@/shared/contracts/external-device'

type SaveKind = 'add' | 'remove' | 'text'

export const AllowedEndpointsSection = ({ initialPolicy }: { initialPolicy?: ExternalTcpPolicy }) => {
  const t = useTranslations('settingsCasting.allowlist')
  const tCasting = useTranslations('settingsCasting')
  const failureText = useFailureText()
  const deploymentListNote = t('deploymentListNote')
  const networkError = t('networkError')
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
    if (!policy || pending) return t('wait')
    setPending(kind)
    setFeedback('')
    try {
      const result = await updateExternalTcpPolicyAction({ revision: policy.revision, endpoints })
      if (!result.ok) {
        if (result.error.code === 'conflict' && (await reloadPolicy())) return t(`conflict.${kind}`)
        const failure = failureText.describe(new ActionResultError(result.error))
        return tCasting('failureWithReference', {
          message: failure.detail ?? failure.title ?? '',
          requestId: result.requestId
        })
      }
      setPolicy(result.data)
      setFeedback(success)
      if (kind === 'add') setEntry('')
      setRemoving(null)
      return undefined
    } catch {
      return t('updateFailed')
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
    else if (policy.endpoints.includes(network)) error = t('alreadyAllowed')
    else if (policy.endpoints.length >= maxExternalAdbTcpEndpoints)
      error = t('tooMany', { max: maxExternalAdbTcpEndpoints })
    if (error) {
      setFieldError(error)
      input.current?.focus()
      return
    }
    void saveFromField('add', [...policy.endpoints, network], t('allowed', { network }))
  }

  return (
    <>
      <SettingsSection
        icon={<IconShieldCheck />}
        title={
          <span
            id='allowed-endpoints'
            className='scroll-mt-6'
          >
            {t('title')}
          </span>
        }
        description={t('description')}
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
              {t('editAsText')}
            </Button>
          ) : undefined
        }
      >
        <SettingsBlock className='grid gap-4'>
          {policy ? (
            <IpRangeAddField
              label={t('rangeLabel')}
              placeholder='10.20.0.0/24'
              description={
                <>
                  {t('rangeHint')}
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
                  pendingLabel={t('allowing')}
                  disabled={Boolean(pending)}
                  onClick={allowNetwork}
                >
                  <IconPlus aria-hidden />
                  {t('allow')}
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
            <IpRangeList label={t('title')}>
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
              title={t('emptyTitle')}
              description={t('emptyDescription')}
            />
          ) : null}
          <p
            role='status'
            className='sr-only'
          >
            {feedback}
          </p>
        </SettingsBlock>
      </SettingsSection>
      <ConfirmMutationDialog
        title={t('removeTitle')}
        description={t.rich('removeDescription', {
          endpoint: removing ?? '',
          code: chunks => <code translate='no'>{chunks}</code>
        })}
        confirmLabel={t('removeConfirm')}
        pendingLabel={t('removing')}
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
              t('removed', { endpoint: removing })
            )
        }}
      >
        {fromDeployment ? <p className='text-sm text-foreground-muted'>{deploymentListNote}</p> : null}
      </ConfirmMutationDialog>
      <IpRangeBulkEditDialog
        open={editingText}
        title={t('editTitle')}
        description={t('editDescription')}
        entries={policy?.endpoints ?? []}
        placeholder={'10.20.0.0/24\n192.168.1.15/32'}
        validate={textEntryError}
        maxEntries={maxExternalAdbTcpEndpoints}
        onSave={async endpoints => save('text', endpoints, t('saved', { count: endpoints.length }))}
        onOpenChange={setEditingText}
      >
        {fromDeployment ? <p className='text-sm text-foreground-muted'>{deploymentListNote}</p> : null}
      </IpRangeBulkEditDialog>
    </>
  )
}

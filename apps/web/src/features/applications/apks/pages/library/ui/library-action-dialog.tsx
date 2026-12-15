'use client'

import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FormField } from '@/components/ui/form-field'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { useFormatters } from '@/lib/use-formatters'
import { availableBlockScopes, blockRuleValue, entryLabel, getActionExclusion } from '../model/library-grid'
import { useExclusionText } from '../model/use-exclusion-text'
import type { ApkBlockScope, ApkLibraryAction, ApkLibraryEntry } from '@/shared/contracts/apk-library'

export type PendingLibraryAction = { action: ApkLibraryAction; entries: ApkLibraryEntry[] }

export const ApkLibraryActionDialog = ({
  pendingAction,
  entries,
  scope,
  reason,
  pending,
  error,
  setScope,
  setReason,
  close,
  confirm
}: {
  pendingAction: PendingLibraryAction | null
  entries: ApkLibraryEntry[]
  scope: ApkBlockScope
  reason: string
  pending: boolean
  error?: string
  setScope: (scope: ApkBlockScope) => void
  setReason: (reason: string) => void
  close: () => void
  confirm: () => void
}) => {
  const t = useTranslations('applications.apks.library.actionDialog')
  const tAction = useTranslations('applications.apks.action')
  const tScope = useTranslations('applications.apks.scope')
  const exclusionText = useExclusionText()
  const formatters = useFormatters()
  const action = pendingAction?.action ?? 'delete'
  const selected = pendingAction?.entries ?? []
  const skipped = selected.flatMap(entry => {
    const exclusion = getActionExclusion(entry, action, scope)
    return exclusion ? [{ entry, exclusion }] : []
  })
  const eligible = selected.filter(entry => !getActionExclusion(entry, action, scope))
  const scopes = action === 'delete' ? [] : availableBlockScopes(selected, action)
  const targets = new Set(eligible.map(entry => blockRuleValue(entry, scope)))
  const affected = action === 'delete' ? eligible : entries.filter(entry => targets.has(blockRuleValue(entry, scope)))
  const apps = new Map(affected.flatMap(entry => entry.apps.map(app => [app.id, app.name])))
  const bytes = eligible.reduce((sum, entry) => sum + (entry.sizeBytes ?? 0), 0)
  const label = tAction(action)
  const description = t(`description.${action}`)

  return (
    <ConfirmMutationDialog
      open={Boolean(pendingAction)}
      title={t('title', { action: label })}
      description={description}
      confirmLabel={label}
      pendingLabel={t('pending')}
      pending={pending}
      tone={action === 'unblock' ? 'warning' : 'danger'}
      confirmDisabled={!eligible.length || (action === 'block' && !reason.trim())}
      error={error}
      onConfirm={confirm}
      onOpenChange={open => {
        if (!open) close()
      }}
    >
      {action !== 'delete' ? (
        <RadioGroup
          aria-label={t('scope')}
          value={scope}
          onValueChange={setScope}
          disabled={pending}
          className='grid gap-1'
        >
          <RadioOption
            value='sha256'
            disabled={!scopes.includes('sha256')}
          >
            <span className='grid gap-1 py-2'>
              <span>{tScope('sha256')}</span>
              <span className='text-xs text-foreground-muted'>{t('scopeHint.sha256')}</span>
            </span>
          </RadioOption>
          <RadioOption
            value='package'
            disabled={!scopes.includes('package')}
          >
            <span className='grid gap-1 py-2'>
              <span>{tScope('package')}</span>
              <span className='text-xs text-foreground-muted'>{t('scopeHint.package')}</span>
            </span>
          </RadioOption>
        </RadioGroup>
      ) : null}
      {action === 'block' ? (
        <FormField
          label={t('reason')}
          layout='vertical'
          required
        >
          <Textarea
            name='reason'
            autoComplete='off'
            rows={2}
            value={reason}
            maxLength={500}
            disabled={pending}
            onChange={event => setReason(event.target.value)}
          />
        </FormField>
      ) : null}
      {action !== 'delete' && targets.size ? (
        <p className='text-sm text-foreground-muted [overflow-wrap:anywhere]'>
          {scope === 'package'
            ? t('packageTargets', { count: targets.size, names: Array.from(targets).join(', ') })
            : t('checksumTargets', { count: targets.size })}
        </p>
      ) : null}
      {action === 'block' && scope === 'package' && affected.length ? (
        <p className='text-sm text-foreground-muted'>{t('matchingEntries', { count: affected.length })}</p>
      ) : null}
      {action === 'block' && apps.size ? (
        <p className='text-sm text-foreground-muted [overflow-wrap:anywhere]'>
          {t('affectedDevices', { devices: Array.from(apps.values()).join(', ') })}
        </p>
      ) : null}
      {action === 'delete' && eligible.length ? (
        <p className='text-sm text-foreground-muted'>
          {t('reclaim', { count: eligible.length, size: formatters.bytes(bytes) })}
        </p>
      ) : null}
      {eligible.length ? (
        <ul className='grid gap-1 pl-4 text-sm [overflow-wrap:anywhere] list-disc'>
          {eligible.map(entry => (
            <li key={entry.id}>{entryLabel(entry)}</li>
          ))}
        </ul>
      ) : null}
      {skipped.length ? (
        <div className='grid gap-1 text-sm [overflow-wrap:anywhere]'>
          <p className='font-medium'>{t('skipped')}</p>
          <ul className='grid gap-1 pl-4 list-disc text-foreground-muted'>
            {skipped.map(({ entry, exclusion }) => (
              <li key={entry.id}>{t('skippedEntry', { name: entryLabel(entry), reason: exclusionText(exclusion) })}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </ConfirmMutationDialog>
  )
}

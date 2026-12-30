'use client'

import { useEffect, useMemo, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Hint } from '@/components/ui/hint'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { useFormatters } from '@/lib/use-formatters'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { DocsLink } from '@/shared/ui/docs-link'
import { backupCreateFormErrors, defaultBackupCreateForm, type BackupCreateForm } from './model/backup-create-form'
import { backupParts } from './model/backup-parts'
import type { BackupsTranslator } from './model/restore-presentation'
import type { Formatters } from '@/lib/formatters'
import type { BackupChoices, BackupEstimate, CreateBackupInput } from '@/shared/contracts/backups'

export type LoadBackupEstimate = (options: BackupChoices, signal: AbortSignal) => Promise<BackupEstimate>

const estimateDelayMs = 300

/** Re-estimates whenever the options change, dropping answers for options that changed since. */
const useBackupEstimate = (options: BackupChoices, load: LoadBackupEstimate) => {
  const t = useTranslations('settingsBackups.createDialog')
  const failureText = useFailureText()
  const key = JSON.stringify(options)
  const [state, setState] = useState<{ key: string; estimate: BackupEstimate | null; error: string | null }>({
    key: '',
    estimate: null,
    error: null
  })
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      load(JSON.parse(key) as BackupChoices, controller.signal).then(
        estimate => {
          if (!controller.signal.aborted) setState({ key, estimate, error: null })
        },
        (error: unknown) => {
          if (!controller.signal.aborted)
            setState(current => ({
              key,
              estimate: current.estimate,
              error: failureText.message(error, t('estimateFailed'))
            }))
        }
      )
    }, estimateDelayMs)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [failureText, key, load, t])
  return {
    // The sizes barely change between options, so the last answer stays on screen while loading.
    estimate: state.estimate,
    current: state.key === key && state.estimate !== null,
    error: state.key === key ? state.error : null
  }
}

const estimateSummary = (
  t: BackupsTranslator,
  formatters: Formatters,
  estimate: BackupEstimate | null,
  current: boolean
) => {
  if (!estimate) return t('createDialog.estimating')
  const free =
    estimate.freeBytes === null
      ? t('createDialog.freeUnknown')
      : t('createDialog.free', { size: formatters.bytes(estimate.freeBytes) })
  const size = formatters.bytes(estimate.estimatedBytes)
  return current ? t('createDialog.estimate', { size, free }) : t('createDialog.estimateUpdating', { size, free })
}

type CreateBackupProps = {
  onOpenChange: (open: boolean) => void
  loadEstimate: LoadBackupEstimate
  onCreate: (input: CreateBackupInput) => Promise<void>
}

const CreateBackupForm = ({ onOpenChange, loadEstimate, onCreate }: CreateBackupProps) => {
  const tBackups = useTranslations('settingsBackups')
  const t = useTranslations('settingsBackups.createDialog')
  const formatters = useFormatters()
  const format = useFormatter()
  const { isFeatureEnabled } = useFeatureFlags()
  const parts = useMemo(() => backupParts(isFeatureEnabled), [isFeatureEnabled])
  const [form, setForm] = useState<BackupCreateForm>(defaultBackupCreateForm)
  const [submitted, setSubmitted] = useState(false)
  const { run, pending, failure, clearFailure } = useAction()
  const options = useMemo(() => ({ includeUploads: form.includeUploads }), [form.includeUploads])
  const { estimate, current, error: estimateError } = useBackupEstimate(options, loadEstimate)
  const errors = backupCreateFormErrors(tBackups, form, current ? estimate : null)
  const update = (patch: Partial<BackupCreateForm>) => setForm(previous => ({ ...previous, ...patch }))

  const submit = async () => {
    setSubmitted(true)
    clearFailure()
    if (Object.keys(errors).length > 0) return
    await run(
      async () => {
        await onCreate({ options, passphrase: form.passphrase })
        onOpenChange(false)
      },
      { fallback: t('startFailed') }
    )
  }

  const uploads = estimate?.uploads
  const offersUploads = isFeatureEnabled('feature.android') || Boolean(uploads?.count)
  return (
    <DialogForm
      submitLabel={t('title')}
      pendingLabel={t('starting')}
      submitDisabled={Boolean(errors.space)}
      pending={pending}
      failure={failure}
      failureTitle={t('startFailedTitle')}
      onSubmit={() => void submit()}
    >
      <div className='grid gap-6'>
        <Section
          title={t('included')}
          surface='plain'
          headingSpacing='compact'
        >
          <div className='grid gap-4'>
            <div className='grid gap-1'>
              <div className='flex items-baseline justify-between gap-4 text-sm'>
                <h3 className='font-medium'>{t('rebroid')}</h3>
                {estimate ? (
                  <span className='shrink-0 text-foreground-muted tabular-nums'>
                    {formatters.bytes(estimate.configurationBytes)}
                  </span>
                ) : null}
              </div>
              <p className='text-sm text-foreground-muted'>
                {t('rebroidDescription', {
                  parts: format.list(parts.holds.map(part => tBackups(`parts.holds.${part}`)))
                })}
                {parts.featuresOff ? ` ${t('featuresOff')}` : null}
              </p>
            </div>
            {offersUploads ? (
              <FormField
                label={t('apks')}
                layout='horizontal'
                description={
                  uploads
                    ? t('apksDescription', { count: uploads.count, size: formatters.bytes(uploads.sizeBytes) })
                    : t('apksUnknown')
                }
              >
                <Switch
                  checked={form.includeUploads}
                  onCheckedChange={includeUploads => update({ includeUploads })}
                />
              </FormField>
            ) : null}
          </div>
        </Section>
        {parts.leavesOut.length > 0 ? (
          <Section
            title={t('leftOut')}
            surface='plain'
            headingSpacing='compact'
            description={
              <>
                {t('leftOutDescription', {
                  parts: format.list(parts.leavesOut.map(part => tBackups(`parts.leavesOut.${part}`)))
                })}{' '}
                <DocsLink to='operations#files-and-disks-of-machines'>{t('leftOutGuide')}</DocsLink>
              </>
            }
          />
        ) : null}
        <Section
          title={t('passphraseSection')}
          description={
            <>
              {t('passphraseSectionDescription')}{' '}
              {t('keysOpen', { parts: format.list(parts.keys.map(part => tBackups(`parts.keys.${part}`))) })}
            </>
          }
          surface='plain'
          headingSpacing='compact'
        >
          {/* items-start keeps both inputs level when only one field shows an error. */}
          <div className='grid items-start gap-4 sm:grid-cols-2'>
            <FormField
              label={t('passphrase')}
              layout='vertical'
              hint={form.passphrase ? t('keepPrivateDescription') : undefined}
              error={submitted ? errors.passphrase : undefined}
            >
              <Input
                type='password'
                autoComplete='new-password'
                value={form.passphrase}
                onChange={event => update({ passphrase: event.target.value })}
              />
            </FormField>
            <FormField
              label={t('confirmPassphrase')}
              layout='vertical'
              error={submitted ? errors.passphraseConfirmation : undefined}
            >
              <Input
                type='password'
                autoComplete='new-password'
                value={form.passphraseConfirmation}
                onChange={event => update({ passphraseConfirmation: event.target.value })}
              />
            </FormField>
          </div>
        </Section>
        <div className='grid gap-3'>
          {estimate || !estimateError ? (
            <p
              className='text-sm text-foreground-muted tabular-nums'
              aria-live='polite'
            >
              {estimateSummary(tBackups, formatters, estimate, current)}
            </p>
          ) : null}
          {estimateError ? (
            <Hint
              live
              tone='warning'
              title={t('estimateFailedTitle')}
            >
              {t('estimateFailedDescription', { error: estimateError })}
            </Hint>
          ) : null}
          {errors.space ? (
            <Notice
              tone='danger'
              title={t('notEnoughSpace')}
              description={errors.space}
            />
          ) : null}
          {form.passphrase ? null : (
            <Notice
              tone='warning'
              title={t('noPassphraseTitle')}
              description={t('noPassphraseDescription')}
            />
          )}
        </div>
      </div>
    </DialogForm>
  )
}

export const CreateBackupDialog = ({ open, ...form }: CreateBackupProps & { open: boolean }) => {
  const t = useTranslations('settingsBackups.createDialog')
  return (
    <FormDialog
      open={open}
      onOpenChange={form.onOpenChange}
      size='2xl'
      title={t('title')}
      description={t('description')}
    >
      <CreateBackupForm {...form} />
    </FormDialog>
  )
}

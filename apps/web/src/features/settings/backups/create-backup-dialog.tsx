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

/** Everything that goes into the file and what does not, for the features that are on. */
const BackupContents = () => {
  const tBackups = useTranslations('settingsBackups')
  const t = useTranslations('settingsBackups.createDialog')
  const format = useFormatter()
  const { isFeatureEnabled } = useFeatureFlags()
  const parts = useMemo(() => backupParts(isFeatureEnabled), [isFeatureEnabled])
  return (
    <Section
      collapsible
      surface='plain'
      headingLevel={3}
      headingSpacing='compact'
      titleClassName='text-sm touch:text-base/6'
      title={t('contents')}
      summary={t('contentsSummary')}
    >
      <dl className='grid gap-3 text-xs leading-relaxed touch:text-sm/5 [&_dd]:text-foreground-muted [&_dd]:first-letter:uppercase [&_dt]:font-medium'>
        <div>
          <dt>{t('included')}</dt>
          <dd>
            {format.list(parts.holds.map(part => tBackups(`parts.holds.${part}`)))}
            {parts.featuresOff ? `. ${t('featuresOff')}` : null}
          </dd>
        </div>
        {parts.leavesOut.length > 0 ? (
          <div>
            <dt>{t('leftOut')}</dt>
            <dd>
              {`${format.list(parts.leavesOut.map(part => tBackups(`parts.leavesOut.${part}`)))}. `}
              <DocsLink to='operations#files-and-disks-of-machines'>{t('leftOutGuide')}</DocsLink>
            </dd>
          </div>
        ) : null}
        <div>
          <dt>{t('keys')}</dt>
          <dd>{format.list(parts.keys.map(part => tBackups(`parts.keys.${part}`)))}</dd>
        </div>
      </dl>
    </Section>
  )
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
  const { isFeatureEnabled } = useFeatureFlags()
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
        await onCreate({ options, passphrase: form.encrypt ? form.passphrase : '' })
        onOpenChange(false)
      },
      { fallback: t('startFailed') }
    )
  }

  const uploads = estimate?.uploads
  const uploadsText = () => {
    if (!form.includeUploads && uploads?.count !== 0) return t('uploadsOff')
    return uploads
      ? t('uploadsDescription', { count: uploads.count, size: formatters.bytes(uploads.sizeBytes) })
      : t('uploadsUnknown')
  }
  const offersUploads =
    isFeatureEnabled('feature.android') || isFeatureEnabled('feature.image-builder') || Boolean(uploads?.count)
  return (
    <DialogForm
      submitLabel={t('title')}
      pendingLabel={t('starting')}
      submitDisabled={Boolean(errors.space)}
      pending={pending}
      failure={failure}
      failureTitle={t('startFailedTitle')}
      leading={
        estimate || !estimateError ? (
          <p
            className='text-sm w-full text-foreground-muted tabular-nums sm:mr-auto sm:w-auto'
            aria-live='polite'
          >
            {estimate ? t('estimate', { size: formatters.bytes(estimate.estimatedBytes) }) : t('estimating')}
          </p>
        ) : undefined
      }
      onSubmit={() => void submit()}
    >
      <div className='grid divide-y divide-surface-border/60 border-y border-surface-border/60 *:py-3.5'>
        {offersUploads ? (
          <FormField
            label={t('uploads')}
            layout='horizontal'
            description={uploadsText()}
          >
            <Switch
              checked={form.includeUploads}
              onCheckedChange={includeUploads => update({ includeUploads })}
            />
          </FormField>
        ) : null}
        <div className='grid gap-4'>
          <FormField
            label={t('encrypt')}
            layout='horizontal'
            description={t(form.encrypt ? 'encryptOn' : 'encryptOff')}
          >
            <Switch
              checked={form.encrypt}
              onCheckedChange={encrypt => update({ encrypt })}
            />
          </FormField>
          {form.encrypt ? (
            // items-start keeps both inputs level when only one field shows an error.
            <div className='grid items-start gap-4 sm:grid-cols-2'>
              <FormField
                label={t('passphrase')}
                layout='vertical'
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
          ) : null}
        </div>
        <BackupContents />
      </div>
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
    </DialogForm>
  )
}

export const CreateBackupDialog = ({ open, ...form }: CreateBackupProps & { open: boolean }) => {
  const t = useTranslations('settingsBackups.createDialog')
  return (
    <FormDialog
      open={open}
      onOpenChange={form.onOpenChange}
      size='lg'
      title={t('title')}
      description={t('description')}
    >
      <CreateBackupForm {...form} />
    </FormDialog>
  )
}

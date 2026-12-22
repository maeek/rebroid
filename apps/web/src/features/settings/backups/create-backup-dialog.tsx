'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'
import { Section } from '@/components/ui/section'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { useFormatters } from '@/lib/use-formatters'
import {
  backupCreateFormErrors,
  backupOptionsFromForm,
  defaultBackupCreateForm,
  runningDevicesNote,
  type BackupCreateForm
} from './model/backup-create-form'
import type { BackupsTranslator } from './model/restore-presentation'
import type { Formatters } from '@/lib/formatters'
import type { BackupEstimate, BackupOptions, CreateBackupInput } from '@/shared/contracts/backups'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

export type LoadBackupEstimate = (options: BackupOptions, signal: AbortSignal) => Promise<BackupEstimate>

const estimateDelayMs = 300

/** Re-estimates whenever the options change, dropping answers for options that changed since. */
const useBackupEstimate = (open: boolean, options: BackupOptions, load: LoadBackupEstimate) => {
  const t = useTranslations('settingsBackups.createDialog')
  const failureText = useFailureText()
  const key = JSON.stringify(options)
  const [state, setState] = useState<{ key: string; estimate: BackupEstimate | null; error: string | null }>({
    key: '',
    estimate: null,
    error: null
  })
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      load(JSON.parse(key) as BackupOptions, controller.signal).then(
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
  }, [failureText, open, key, load, t])
  return {
    // Devices and free space barely change between options, so the last answer stays on screen while loading.
    estimate: state.estimate,
    current: state.key === key && state.estimate !== null,
    error: state.key === key ? state.error : null
  }
}

const SwitchField = ({
  label,
  description,
  checked,
  onCheckedChange,
  disabled
}: {
  label: string
  description: ReactNode
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
}) => (
  <FormField
    label={label}
    layout='horizontal'
    description={description}
  >
    <Switch
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
    />
  </FormField>
)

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

export const CreateBackupDialog = ({
  open,
  onOpenChange,
  loadEstimate,
  onCreate,
  hostKinds = []
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  loadEstimate: LoadBackupEstimate
  onCreate: (input: CreateBackupInput) => Promise<void>
  /** The kinds of virtual machine host there are: the backup also holds the keys Rebroid uses for agents and SSH. */
  hostKinds?: readonly VirtualMachineHost['kind'][]
}) => {
  const tBackups = useTranslations('settingsBackups')
  const t = useTranslations('settingsBackups.createDialog')
  const formatters = useFormatters()
  const failureText = useFailureText()
  const [form, setForm] = useState<BackupCreateForm>(defaultBackupCreateForm)
  const [submitted, setSubmitted] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const options = useMemo(() => backupOptionsFromForm(form), [form])
  const { estimate, current, error: estimateError } = useBackupEstimate(open, options, loadEstimate)
  const errors = backupCreateFormErrors(tBackups, form, current ? estimate : null)
  const update = (patch: Partial<BackupCreateForm>) => setForm(previous => ({ ...previous, ...patch }))

  const close = (next: boolean) => {
    if (pending) return
    onOpenChange(next)
    if (!next) {
      setForm(defaultBackupCreateForm)
      setSubmitted(false)
      setFailure(null)
    }
  }

  const submit = async () => {
    setSubmitted(true)
    setFailure(null)
    if (Object.keys(errors).length > 0 || pending) return
    setPending(true)
    try {
      await onCreate({ options, passphrase: form.passphrase })
      setPending(false)
      close(false)
    } catch (error) {
      setFailure(failureText.message(error, t('startFailed')))
      setPending(false)
    }
  }

  const devices = estimate?.devices ?? []
  const runningNote = runningDevicesNote(tBackups, form, estimate)
  return (
    <Dialog
      open={open}
      onOpenChange={close}
    >
      <DialogContent className='sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className='grid gap-6'
          onSubmit={event => {
            event.preventDefault()
            void submit()
          }}
        >
          <Section
            title={t('contents')}
            surface='plain'
            headingSpacing='compact'
          >
            <div className='grid gap-4'>
              <SwitchField
                label={t('deviceData')}
                description={t('deviceDataDescription')}
                checked={form.includeDeviceData}
                onCheckedChange={includeDeviceData => update({ includeDeviceData })}
              />
              {form.includeDeviceData ? (
                <div className='grid gap-4 border-l border-surface-border pl-4'>
                  <SwitchField
                    label={t('skipUserFiles')}
                    description={t('skipUserFilesDescription')}
                    checked={form.skipUserFiles}
                    onCheckedChange={skipUserFiles => update({ skipUserFiles })}
                  />
                  <FormField
                    label={t('profiles')}
                    layout='vertical'
                  >
                    <SegmentedControl
                      value={form.profiles}
                      options={[
                        { value: 'all', label: t('profilesAll') },
                        { value: 'active', label: t('profilesActive') }
                      ]}
                      onValueChange={profiles => update({ profiles })}
                    />
                  </FormField>
                  <FormField
                    label={t('runningDevices')}
                    layout='vertical'
                    description={
                      <>
                        {runningNote ? <span className='block text-foreground'>{runningNote}</span> : null}
                        {t('runningDevicesDescription')}
                      </>
                    }
                  >
                    <SegmentedControl
                      value={form.runningDevices}
                      options={[
                        { value: 'skip', label: t('runningSkip') },
                        { value: 'stop', label: t('runningStop') }
                      ]}
                      onValueChange={runningDevices => update({ runningDevices })}
                    />
                  </FormField>
                  <FormField
                    label={t('devices')}
                    layout='vertical'
                    error={submitted ? errors.devices : undefined}
                  >
                    <div className='grid w-full gap-2'>
                      <RadioGroup
                        aria-label={t('devices')}
                        value={form.deviceSelection}
                        onValueChange={value => update({ deviceSelection: value })}
                        className='grid gap-1'
                      >
                        <RadioOption value='all'>{t('everyDevice')}</RadioOption>
                        <RadioOption value='chosen'>{t('chosenDevices')}</RadioOption>
                      </RadioGroup>
                      {form.deviceSelection === 'chosen' ? (
                        <ul
                          aria-label={t('devicesToInclude')}
                          className='grid max-h-56 gap-1 overflow-y-auto rounded-control border border-surface-border/60 p-2'
                        >
                          {devices.length === 0 ? (
                            <li className='px-2 py-1 text-foreground-muted'>
                              {estimate ? t('noDevices') : t('loadingDevices')}
                            </li>
                          ) : null}
                          {devices.map(device => (
                            <li key={device.id}>
                              <label className='flex min-h-9 cursor-pointer items-center gap-3 rounded-control px-2 hover:bg-control-hover'>
                                <Checkbox
                                  aria-label={device.name}
                                  checked={form.deviceIds.includes(device.id)}
                                  onCheckedChange={checked =>
                                    update({
                                      deviceIds: checked
                                        ? [...form.deviceIds, device.id]
                                        : form.deviceIds.filter(id => id !== device.id)
                                    })
                                  }
                                />
                                <span className='min-w-0 flex-1 truncate'>{device.name}</span>
                                <span className='text-xs text-foreground-muted tabular-nums'>
                                  {device.status === 'running' ? t('deviceRunning') : ''}
                                  {device.sizeBytes === null ? t('sizeUnknown') : formatters.bytes(device.sizeBytes)}
                                </span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </FormField>
                </div>
              ) : null}
              <SwitchField
                label={t('apks')}
                description={t('apksDescription')}
                checked={form.includeApks}
                onCheckedChange={includeApks => update({ includeApks })}
              />
              <SwitchField
                label={t('adbKey')}
                description={t('adbKeyDescription')}
                checked={form.includeExternalAdbKey}
                onCheckedChange={includeExternalAdbKey => update({ includeExternalAdbKey })}
              />
            </div>
          </Section>
          <Section
            title={t('passphraseSection')}
            description={t('passphraseSectionDescription')}
            surface='plain'
            headingSpacing='compact'
          >
            {/* items-start keeps both inputs level when only one field shows an error. */}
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
              <Notice
                tone='warning'
                title={t('estimateFailedTitle')}
                description={t('estimateFailedDescription', { error: estimateError })}
              />
            ) : null}
            {errors.space ? (
              <Notice
                tone='danger'
                title={t('notEnoughSpace')}
                description={errors.space}
              />
            ) : null}
            {hostKinds.includes('agent') ? (
              <Notice
                tone='info'
                title={t('hostAgents')}
              />
            ) : null}
            {hostKinds.includes('ssh') ? (
              <Notice
                tone='info'
                title={t('sshHostKeys')}
              />
            ) : null}
            {form.passphrase ? (
              <Notice
                tone='warning'
                title={t('keepPrivate')}
                description={t('keepPrivateDescription')}
              />
            ) : (
              <Notice
                tone='warning'
                title={t('noPassphraseTitle')}
                description={t('noPassphraseDescription')}
              />
            )}
            {failure ? (
              <Notice
                tone='danger'
                title={t('startFailedTitle')}
                description={failure}
              />
            ) : null}
          </div>
          <DialogActions
            cancelVariant='ghost'
            pending={pending}
            pendingLabel={t('starting')}
            disabled={Boolean(errors.space)}
            submitLabel={t('title')}
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}

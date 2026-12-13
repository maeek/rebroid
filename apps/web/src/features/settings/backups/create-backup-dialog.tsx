'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { Notice } from '@/components/ui/notice'
import { RadioGroup, RadioOption } from '@/components/ui/radio-group'
import { Section } from '@/components/ui/section'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { formatBytes } from '@/lib/format-bytes'
import {
  backupCreateFormErrors,
  backupOptionsFromForm,
  defaultBackupCreateForm,
  runningDevicesNote,
  type BackupCreateForm
} from './model/backup-create-form'
import type { BackupEstimate, BackupOptions, CreateBackupInput } from '@/shared/contracts/backups'

export type LoadBackupEstimate = (options: BackupOptions, signal: AbortSignal) => Promise<BackupEstimate>

const estimateDelayMs = 300

/** Re-estimates whenever the options change, dropping answers for options that changed since. */
const useBackupEstimate = (open: boolean, options: BackupOptions, load: LoadBackupEstimate) => {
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
              error: getDisplayErrorMessage(error, 'Could not estimate the backup size.')
            }))
        }
      )
    }, estimateDelayMs)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [open, key, load])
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

const estimateSummary = (estimate: BackupEstimate | null, current: boolean) => {
  if (!estimate) return 'Estimating the backup size…'
  const free = estimate.freeBytes === null ? 'free space unknown' : `${formatBytes(estimate.freeBytes)} free`
  return `Estimated size ${current ? '' : '(updating) '}${formatBytes(estimate.estimatedBytes)} · ${free} in the backups directory`
}

const estimateFailureNextStep =
  'Rebroid checks the free space again when the backup starts, and refuses a backup that does not fit.'

export const CreateBackupDialog = ({
  open,
  onOpenChange,
  loadEstimate,
  onCreate
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  loadEstimate: LoadBackupEstimate
  onCreate: (input: CreateBackupInput) => Promise<void>
}) => {
  const [form, setForm] = useState<BackupCreateForm>(defaultBackupCreateForm)
  const [submitted, setSubmitted] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const options = useMemo(() => backupOptionsFromForm(form), [form])
  const { estimate, current, error: estimateError } = useBackupEstimate(open, options, loadEstimate)
  const errors = backupCreateFormErrors(form, current ? estimate : null)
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
      setFailure(getDisplayErrorMessage(error, 'Could not start the backup.'))
      setPending(false)
    }
  }

  const devices = estimate?.devices ?? []
  const runningNote = runningDevicesNote(form, estimate)
  return (
    <Dialog
      open={open}
      onOpenChange={close}
    >
      <DialogContent className='sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>Create backup</DialogTitle>
          <DialogDescription>
            Accounts, devices, workflows and settings are always included. The backup runs in the background and is
            saved in the backups directory on the host, ready to download.
          </DialogDescription>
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
            title='Contents'
            surface='plain'
            headingSpacing='compact'
          >
            <div className='grid gap-4'>
              <SwitchField
                label='Device data'
                description="Copies each device's Android data. Without it, devices come back empty after a restore."
                checked={form.includeDeviceData}
                onCheckedChange={includeDeviceData => update({ includeDeviceData })}
              />
              {form.includeDeviceData ? (
                <div className='grid gap-4 border-l border-surface-border pl-4'>
                  <SwitchField
                    label='Skip user files'
                    description='Leaves out Downloads, photos, videos and music. App data, including Android/data, obb and media, is kept.'
                    checked={form.skipUserFiles}
                    onCheckedChange={skipUserFiles => update({ skipUserFiles })}
                  />
                  <FormField
                    label='Profiles'
                    layout='vertical'
                  >
                    <SegmentedControl
                      value={form.profiles}
                      options={[
                        { value: 'all', label: 'All saved profiles' },
                        { value: 'active', label: 'Active profile only' }
                      ]}
                      onValueChange={profiles => update({ profiles })}
                    />
                  </FormField>
                  <FormField
                    label='Running devices'
                    layout='vertical'
                    description={
                      <>
                        {runningNote ? <span className='block text-foreground'>{runningNote}</span> : null}
                        Devices in the backup can&apos;t start while their data is copied.
                      </>
                    }
                  >
                    <SegmentedControl
                      value={form.runningDevices}
                      options={[
                        { value: 'skip', label: 'Skip them' },
                        { value: 'stop', label: 'Stop, then start again' }
                      ]}
                      onValueChange={runningDevices => update({ runningDevices })}
                    />
                  </FormField>
                  <FormField
                    label='Devices'
                    layout='vertical'
                    error={submitted ? errors.devices : undefined}
                  >
                    <div className='grid w-full gap-2'>
                      <RadioGroup
                        aria-label='Devices'
                        value={form.deviceSelection}
                        onValueChange={value => update({ deviceSelection: value })}
                        className='grid gap-1'
                      >
                        <RadioOption value='all'>Every device</RadioOption>
                        <RadioOption value='chosen'>Chosen devices</RadioOption>
                      </RadioGroup>
                      {form.deviceSelection === 'chosen' ? (
                        <ul
                          aria-label='Devices to include'
                          className='grid max-h-56 gap-1 overflow-y-auto rounded-control border border-surface-border/60 p-2'
                        >
                          {devices.length === 0 ? (
                            <li className='px-2 py-1 text-foreground-muted'>
                              {estimate ? 'There are no devices.' : 'Loading devices…'}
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
                                  {device.status === 'running' ? 'Running · ' : ''}
                                  {device.sizeBytes === null ? 'size unknown' : formatBytes(device.sizeBytes)}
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
                label='Uploaded APKs'
                description='Keeps the APK library and reinstalls working after a restore.'
                checked={form.includeApks}
                onCheckedChange={includeApks => update({ includeApks })}
              />
              <SwitchField
                label='External ADB key'
                description='Phones you already authorized will not ask again after a restore.'
                checked={form.includeExternalAdbKey}
                onCheckedChange={includeExternalAdbKey => update({ includeExternalAdbKey })}
              />
            </div>
          </Section>
          <Section
            title='Passphrase'
            description='Optional. Protects the keys in the backup. If you set one, you need it to restore; it cannot be recovered.'
            surface='plain'
            headingSpacing='compact'
          >
            {/* items-start keeps both inputs level when only one field shows an error. */}
            <div className='grid items-start gap-4 sm:grid-cols-2'>
              <FormField
                label='Passphrase'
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
                label='Confirm passphrase'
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
                {estimateSummary(estimate, current)}
              </p>
            ) : null}
            {estimateError ? (
              <Notice
                tone='warning'
                title='Could not estimate the backup size'
                description={`${estimateError} ${estimateFailureNextStep}`}
              />
            ) : null}
            {errors.space ? (
              <Notice
                tone='danger'
                title='Not enough space'
                description={errors.space}
              />
            ) : null}
            {form.passphrase ? (
              <Notice
                tone='warning'
                title='Keep the backup file private'
                description='The passphrase protects only the keys. Anyone with the file can read accounts, workflows, settings and device data.'
              />
            ) : (
              <Notice
                tone='warning'
                title='No passphrase: keep the backup file private'
                description='Without a passphrase the keys are stored unprotected. Anyone with the file gets the keys too, along with accounts, workflows, settings and device data.'
              />
            )}
            {failure ? (
              <Notice
                tone='danger'
                title='Could not start the backup'
                description={failure}
              />
            ) : null}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button
                type='button'
                variant='ghost'
                disabled={pending}
              >
                Cancel
              </Button>
            </DialogClose>
            <MutationButton
              type='submit'
              pending={pending}
              pendingLabel='Starting…'
              disabled={Boolean(errors.space)}
            >
              Create backup
            </MutationButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

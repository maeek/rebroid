'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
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
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Section } from '@/components/ui/section'
import { Switch } from '@/components/ui/switch'
import { useFailureText } from '@/hooks/use-failure-text'
import { formatBytes } from '@/lib/format-bytes'
import { countLabel } from '@/lib/plural'
import {
  restoreConfirmationText,
  type RestorePreflightProgress,
  type RestorePreflightReport
} from '@/shared/contracts/backups'
import { useBackupPresentation } from '@/shared/ui/backups/use-backup-presentation'
import {
  egressRouteWarning,
  formatBackupTime,
  restoreCheckProgress,
  restoreFits,
  restoreSpaceShortfall,
  restorePreflightFailure,
  restoreSpaceNeeded
} from './model/restore-presentation'
import type { RestoreApi } from './model/restore-api'
import type { RestorePreflightFailure } from './model/restore-presentation'

type Step =
  | { kind: 'passphrase'; failure?: RestorePreflightFailure }
  | { kind: 'checking'; preflightId: string; progress?: RestorePreflightProgress }
  | { kind: 'failed'; failure: RestorePreflightFailure }
  | { kind: 'review' | 'confirm'; preflightId: string; report: RestorePreflightReport }

const NameList = ({ label, children }: { label: string; children: ReactNode }) => (
  <ul
    aria-label={label}
    className='grid max-h-40 gap-0.5 overflow-y-auto text-sm'
  >
    {children}
  </ul>
)

const ReportSection = ({
  title,
  description,
  children
}: {
  title: string
  description?: ReactNode
  children?: ReactNode
}) => (
  <Section
    title={title}
    description={description}
    surface='plain'
    headingSpacing='compact'
  >
    {children}
  </Section>
)

const notEnoughSpace = (
  space: RestorePreflightReport['space'],
  shortfall: ReturnType<typeof restoreSpaceShortfall>,
  keepCurrentDeviceData: boolean
) => {
  if (shortfall === 'files')
    return (
      `The backups or uploads directory has no room for the replaced files ` +
      `(${formatBytes(space.preRestoreCopyBytes ?? 0)}) and uploaded APKs (${formatBytes(space.apkBytes)}). ` +
      'Free space on the host, then check the backup again.'
    )
  return keepCurrentDeviceData
    ? 'The restored device data and the copy of current data do not fit. Turn off Keep current device data, or free space on the host.'
    : 'The restored device data does not fit. Free space on the host, then check the backup again.'
}

const volumesFree = (space: RestorePreflightReport['space']) =>
  space.volumesFreeBytes === null ? 'free space unknown' : `${formatBytes(space.volumesFreeBytes)} free`

const RestoreReport = ({ report }: { report: RestorePreflightReport }) => {
  const presentation = useBackupPresentation()
  const { backup, devices, externalDevices, devicesOnlyHere, runningDevices, space, warnings } = report
  const warningLines = [
    ...(warnings.apiTokens > 0
      ? [
          `${countLabel(warnings.apiTokens, 'API token', 'API tokens')} in the backup will work again, including any revoked since it was made.`
        ]
      : []),
    ...warnings.imagesToRebuild.map(device => `${device.name} needs its runtime image rebuilt (${device.image}).`),
    ...warnings.skippedDevices.map(device => `${device.name} is not in the backup: ${device.message}`),
    ...warnings.reattachDevices.map(device => `${device.name} must be attached again.`),
    ...(warnings.egressRoutes ?? []).map(route => egressRouteWarning(route, 'before'))
  ]
  return (
    <div className='grid gap-5'>
      <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm'>
        <dt className='text-foreground-muted'>Created</dt>
        <dd>{formatBackupTime(backup.createdAt)}</dd>
        <dt className='text-foreground-muted'>Made by</dt>
        <dd>{backup.rebroidVersion}</dd>
        <dt className='text-foreground-muted'>Contents</dt>
        <dd>{presentation.contentsSummary(backup.options)}</dd>
        <dt className='text-foreground-muted'>Passphrase</dt>
        <dd>{backup.passphraseProtected ? 'Protects the keys' : 'None, the keys are not protected'}</dd>
      </dl>
      <ReportSection
        title={`Devices in the backup (${devices.length + externalDevices.length})`}
        description='They replace the devices on this instance and start stopped.'
      >
        {devices.length + externalDevices.length > 0 ? (
          <NameList label='Devices in the backup'>
            {devices.map(device => (
              <li key={device.id}>
                <span className='font-medium'>{device.name}</span>
                {device.dataIncluded ? null : <span className='text-foreground-muted'> · without device data</span>}
              </li>
            ))}
            {externalDevices.map(device => (
              <li key={device.id}>
                <span className='font-medium'>{device.name}</span>
                <span className='text-foreground-muted'> · external, attach again after the restore</span>
              </li>
            ))}
          </NameList>
        ) : null}
      </ReportSection>
      {devicesOnlyHere.length > 0 ? (
        <ReportSection
          title={`Only on this instance (${devicesOnlyHere.length})`}
          description='Rebroid stops tracking these devices. Their data volumes are kept on the host.'
        >
          <NameList label='Devices only on this instance'>
            {devicesOnlyHere.map(device => (
              <li
                key={device.id}
                className='font-medium'
              >
                {device.name}
              </li>
            ))}
          </NameList>
        </ReportSection>
      ) : null}
      {runningDevices.length > 0 ? (
        <ReportSection
          title={`Running devices to stop (${runningDevices.length})`}
          description='Running work finishes first, then they stop. Unsaved work in them is lost.'
        >
          <NameList label='Running devices to stop'>
            {runningDevices.map(device => (
              <li
                key={device.id}
                className='font-medium'
              >
                {device.name}
              </li>
            ))}
          </NameList>
        </ReportSection>
      ) : null}
      <p className='text-sm text-foreground-muted tabular-nums'>
        Device data in the backup takes at least {formatBytes(space.restoredVolumeBytes)} · {volumesFree(space)} for
        device data
      </p>
      {warningLines.length > 0 ? (
        <Notice
          tone='warning'
          title='Check after the restore'
        >
          <ul className='grid gap-0.5 text-foreground-muted'>
            {warningLines.map(line => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
    </div>
  )
}

const CheckingBackup = ({
  progress,
  children
}: {
  progress: RestorePreflightProgress | undefined
  children: ReactNode
}) => {
  const { label, percent, detail } = restoreCheckProgress(progress)
  return (
    <div className='grid gap-4'>
      <Notice
        tone='info'
        title='Checking the backup'
        description='Rebroid reads every file in the backup and upgrades a copy of its databases while everything keeps running. Nothing changes until you confirm.'
      >
        <div
          className='mt-1 grid gap-1'
          aria-live='polite'
        >
          <p className='text-foreground tabular-nums'>
            {label}
            {percent === null ? '…' : ` · ${percent}%`}
          </p>
          <OperationProgress
            value={percent}
            label='Check progress'
          />
          {detail ? <p className='text-foreground-muted tabular-nums'>{detail}</p> : null}
        </div>
      </Notice>
      <DialogFooter>{children}</DialogFooter>
    </div>
  )
}

/**
 * Restores a backup in the backups directory: checks it with its passphrase while Rebroid keeps running,
 * shows what the restore changes, then re-verifies the administrator before scheduling it.
 */
export const RestoreBackupDialog = ({
  open,
  fileName,
  passphraseProtected,
  api,
  pollIntervalMs = 1500,
  onOpenChange,
  onRestoreStarted
}: {
  open: boolean
  fileName: string | null
  /** From the backup's manifest; undefined when unknown, so the passphrase is asked for but optional. */
  passphraseProtected?: boolean
  api: RestoreApi
  pollIntervalMs?: number
  onOpenChange: (open: boolean) => void
  onRestoreStarted: () => void
}) => {
  const failureText = useFailureText()
  const [step, setStep] = useState<Step>({ kind: 'passphrase' })
  const [passphrase, setPassphrase] = useState('')
  const [keepCurrentDeviceData, setKeepCurrentDeviceData] = useState(true)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const passphraseInput = useRef<HTMLInputElement>(null)

  const reset = () => {
    setStep({ kind: 'passphrase' })
    setPassphrase('')
    setPassword('')
    setConfirmation('')
    setFailure(null)
    setPending(false)
  }

  const close = (next: boolean) => {
    if (pending && !next) return
    onOpenChange(next)
    if (!next) reset()
  }

  const preflightId = step.kind === 'checking' ? step.preflightId : null
  useEffect(() => {
    if (!preflightId) return
    const controller = new AbortController()
    let timer: number | undefined
    const poll = async () => {
      try {
        const preflight = await api.getPreflight(preflightId, controller.signal)
        if (controller.signal.aborted) return
        if (preflight.status === 'running') {
          setStep({ kind: 'checking', preflightId, progress: preflight.progress })
          timer = window.setTimeout(() => void poll(), pollIntervalMs)
          return
        }
        if (preflight.status === 'passed' && preflight.report) {
          setKeepCurrentDeviceData(preflight.report.space.fitsKeepingCurrentDeviceData)
          setStep({ kind: 'review', preflightId, report: preflight.report })
          return
        }
        const result = restorePreflightFailure(preflight.error)
        setStep(result.retryPassphrase ? { kind: 'passphrase', failure: result } : { kind: 'failed', failure: result })
      } catch (error) {
        if (controller.signal.aborted) return
        const description = failureText.message(error, 'The backup check stopped answering.')
        setStep({ kind: 'failed', failure: { title: 'Could not check the backup', description } })
      }
    }
    void poll()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [failureText, api, preflightId, pollIntervalMs])

  const passphraseFailure = step.kind === 'passphrase' ? step.failure : undefined
  // A backup without a passphrase asks for none, unless the check says otherwise.
  const asksPassphrase = passphraseProtected !== false || passphraseFailure !== undefined
  const passphraseRequired = passphraseProtected === true || passphraseFailure !== undefined
  const canCheck = !passphraseRequired || passphrase !== ''

  const startCheck = async () => {
    if (!fileName || !canCheck || pending) return
    setPending(true)
    setFailure(null)
    try {
      const preflight = await api.startPreflight({ fileName, passphrase: asksPassphrase ? passphrase : '' })
      setStep({ kind: 'checking', preflightId: preflight.id })
    } catch (error) {
      setFailure(failureText.message(error, 'Could not check the backup.'))
    } finally {
      setPending(false)
    }
  }

  const report = step.kind === 'review' || step.kind === 'confirm' ? step.report : null
  const fits = report !== null && restoreFits(report.space, keepCurrentDeviceData)

  const needed = report ? formatBytes(restoreSpaceNeeded(report.space, keepCurrentDeviceData)) : ''
  const spaceNeed = report
    ? `With this choice the restore needs at least ${needed} of ${volumesFree(report.space)} for device data.`
    : ''
  const shortfall = report ? restoreSpaceShortfall(report.space, keepCurrentDeviceData) : null

  const restore = async () => {
    if (step.kind !== 'confirm' || pending || !fits) return
    setPending(true)
    setFailure(null)
    try {
      await api.requestRestore({ preflightId: step.preflightId, keepCurrentDeviceData, password, confirmation })
      onRestoreStarted()
    } catch (error) {
      setFailure(failureText.message(error, 'Could not start the restore.'))
      setPending(false)
    }
  }

  const cancel = (
    <DialogClose asChild>
      <Button
        type='button'
        variant='ghost'
        disabled={pending}
      >
        Cancel
      </Button>
    </DialogClose>
  )

  const failureNotice = failure ? (
    <Notice
      tone='danger'
      title={step.kind === 'confirm' ? 'Could not start the restore' : 'Could not check the backup'}
      description={failure}
    />
  ) : null

  return (
    <Dialog
      open={open}
      onOpenChange={close}
    >
      <DialogContent
        className='sm:max-w-2xl'
        initialFocus={step.kind === 'passphrase' && asksPassphrase ? passphraseInput : undefined}
      >
        <DialogHeader>
          <DialogTitle>{step.kind === 'confirm' ? 'Confirm restore' : 'Restore backup'}</DialogTitle>
          <DialogDescription className='[overflow-wrap:anywhere]'>{fileName}</DialogDescription>
        </DialogHeader>
        {step.kind === 'passphrase' ? (
          <form
            noValidate
            className='grid gap-4'
            onSubmit={event => {
              event.preventDefault()
              void startCheck()
            }}
          >
            <p className='text-sm text-foreground-muted'>
              Rebroid checks the backup while everything keeps running. Nothing changes until you confirm.
            </p>
            {asksPassphrase ? (
              <FormField
                label='Passphrase'
                layout='vertical'
                required={passphraseRequired}
                description={
                  passphraseRequired
                    ? 'The passphrase set when the backup was created.'
                    : 'The passphrase set when the backup was created. Leave it empty if the backup has none.'
                }
                error={step.failure?.description}
              >
                <Input
                  ref={passphraseInput}
                  type='password'
                  autoComplete='off'
                  value={passphrase}
                  onChange={event => setPassphrase(event.target.value)}
                />
              </FormField>
            ) : (
              <p className='text-sm'>This backup has no passphrase, so none is needed to restore it.</p>
            )}
            {failureNotice}
            <DialogFooter>
              {cancel}
              <MutationButton
                type='submit'
                pending={pending}
                pendingLabel='Checking…'
                disabled={!canCheck}
              >
                Check backup
              </MutationButton>
            </DialogFooter>
          </form>
        ) : null}
        {step.kind === 'checking' ? <CheckingBackup progress={step.progress}>{cancel}</CheckingBackup> : null}
        {step.kind === 'failed' ? (
          <div className='grid gap-4'>
            <Notice
              tone='danger'
              title={step.failure.title}
              description={`${step.failure.description} Nothing was changed.`}
            />
            <DialogFooter>
              {cancel}
              <Button
                type='button'
                variant='outline'
                onClick={() => setStep({ kind: 'passphrase' })}
              >
                Check again
              </Button>
            </DialogFooter>
          </div>
        ) : null}
        {step.kind === 'review' ? (
          <div className='grid gap-5'>
            <RestoreReport report={step.report} />
            <DialogFooter>
              {cancel}
              <Button
                type='button'
                onClick={() => setStep({ ...step, kind: 'confirm' })}
              >
                Continue
              </Button>
            </DialogFooter>
          </div>
        ) : null}
        {step.kind === 'confirm' ? (
          <form
            noValidate
            className='grid gap-5'
            onSubmit={event => {
              event.preventDefault()
              void restore()
            }}
          >
            <p className='text-sm text-foreground-muted'>
              Rebroid stops every device, restarts and applies the backup. The console is unavailable until it is back,
              and everyone is signed out.
            </p>
            <FormField
              label='Keep current device data'
              layout='horizontal'
              description={`Copies the device data the restore replaces first, so it can be rolled back. ${spaceNeed}`}
            >
              <Switch
                checked={keepCurrentDeviceData}
                disabled={pending}
                onCheckedChange={setKeepCurrentDeviceData}
              />
            </FormField>
            {keepCurrentDeviceData ? null : (
              <Notice
                tone='warning'
                title='Device data cannot be rolled back'
                description='Current device data is replaced without a copy. If the restore fails or you change your mind, it cannot be rolled back.'
              />
            )}
            {fits || !report ? null : (
              <Notice
                tone='danger'
                title='Not enough space'
                description={notEnoughSpace(report.space, shortfall, keepCurrentDeviceData)}
              />
            )}
            <div className='grid items-start gap-4 sm:grid-cols-2'>
              <FormField
                label='Your password'
                layout='vertical'
                required
              >
                <Input
                  type='password'
                  autoComplete='current-password'
                  disabled={pending}
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                />
              </FormField>
              <FormField
                label='Confirmation text'
                layout='vertical'
                required
                description={
                  <>
                    Enter <code className='font-medium text-foreground'>{restoreConfirmationText}</code> to confirm.
                  </>
                }
              >
                <Input
                  autoComplete='off'
                  autoCapitalize='off'
                  spellCheck={false}
                  disabled={pending}
                  value={confirmation}
                  onChange={event => setConfirmation(event.target.value)}
                />
              </FormField>
            </div>
            {failureNotice}
            <DialogFooter>
              <Button
                type='button'
                variant='ghost'
                disabled={pending}
                onClick={() => setStep({ ...step, kind: 'review' })}
              >
                Back
              </Button>
              <MutationButton
                type='submit'
                variant='danger'
                pending={pending}
                pendingLabel='Starting…'
                disabled={!fits || !password || confirmation !== restoreConfirmationText}
              >
                Restore backup
              </MutationButton>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

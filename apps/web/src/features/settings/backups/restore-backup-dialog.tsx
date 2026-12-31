'use client'

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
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
import { useFormatters } from '@/lib/use-formatters'
import {
  restoreConfirmationText,
  type RestorePreflightProgress,
  type RestorePreflightReport
} from '@/shared/contracts/backups'
import { useBackupPresentation } from '@/shared/ui/backups/use-backup-presentation'
import {
  egressRouteWarning,
  formatBackupTime,
  holdsDeviceData,
  restoreCheckProgress,
  restoreFits,
  restoreSpaceShortfall,
  restorePreflightFailure,
  restoreSpaceNeeded,
  missingGpuWarning,
  startsEmptyWarning,
  type BackupsTranslator,
  RestorePreflightFailure
} from './model/restore-presentation'
import type { RestoreApi } from './model/restore-api'
import type { Formatters } from '@/lib/formatters'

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
  t: BackupsTranslator,
  formatters: Formatters,
  space: RestorePreflightReport['space'],
  shortfall: ReturnType<typeof restoreSpaceShortfall>,
  keepCurrentDeviceData: boolean
) => {
  if (shortfall === 'files')
    return t('restoreDialog.notEnoughFiles', {
      replaced: formatters.bytes(space.preRestoreCopyBytes ?? 0),
      uploads: formatters.bytes(space.uploadBytes)
    })
  return keepCurrentDeviceData ? t('restoreDialog.notEnoughKeeping') : t('restoreDialog.notEnoughDeviceData')
}

const volumesFree = (t: BackupsTranslator, formatters: Formatters, space: RestorePreflightReport['space']) =>
  space.volumesFreeBytes === null
    ? t('restoreDialog.report.freeUnknown')
    : t('restoreDialog.report.free', { size: formatters.bytes(space.volumesFreeBytes) })

/** What the backup brings back, by part. A part that it has nothing of is left out. */
const RestoredParts = ({ report }: { report: RestorePreflightReport }) => {
  const t = useTranslations('settingsBackups.restoreDialog.report')
  const format = useFormatter()
  const formatters = useFormatters()
  const { devices, externalDevices, containers, counts } = report
  const withoutData = holdsDeviceData(report) ? devices.filter(({ dataIncluded }) => !dataIncluded) : []
  const parts = [
    { id: 'accounts', count: counts.accounts, names: [] },
    { id: 'devices', count: devices.length, names: devices },
    { id: 'externalDevices', count: externalDevices.length, names: externalDevices },
    { id: 'containers', count: containers.length, names: containers },
    { id: 'containerTemplates', count: counts.containerTemplates, names: [] },
    { id: 'virtualMachineHosts', count: counts.virtualMachineHosts, names: [] },
    { id: 'remoteDesktops', count: counts.remoteDesktops, names: [] },
    { id: 'workflows', count: counts.workflows, names: [] }
  ] as const
  const list = (machines: ReadonlyArray<{ name: string }>) => format.list(machines.map(({ name }) => name))
  return (
    <ReportSection
      title={t('partsTitle')}
      description={t('partsDescription')}
    >
      <dl className='grid max-h-60 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 overflow-y-auto text-sm'>
        {parts
          .filter(({ count }) => count > 0)
          .map(({ id, count, names }) => (
            <Fragment key={id}>
              <dt className='text-foreground-muted'>{t(`parts.${id}`)}</dt>
              <dd className='tabular-nums [overflow-wrap:anywhere]'>
                {names.length > 0 ? t('named', { count, names: list(names) }) : formatters.number(count)}
                {id === 'devices' && withoutData.length > 0 ? (
                  <span className='block text-foreground-muted'>
                    {t('withoutDataNote', { names: list(withoutData) })}
                  </span>
                ) : null}
              </dd>
            </Fragment>
          ))}
      </dl>
    </ReportSection>
  )
}

/** Backups of releases up to v1.0.0 encrypt only their keys with the passphrase. */
const passphraseText = ({ passphraseProtected, encrypted }: RestorePreflightReport['backup']) => {
  if (encrypted) return 'passphraseProtected'
  return passphraseProtected ? 'passphraseKeysOnly' : 'passphraseNone'
}

const RestoreReport = ({ report }: { report: RestorePreflightReport }) => {
  const presentation = useBackupPresentation()
  const tBackups = useTranslations('settingsBackups')
  const t = useTranslations('settingsBackups.restoreDialog.report')
  const format = useFormatter()
  const formatters = useFormatters()
  const { backup, onlyHere, runningMachines, space, warnings } = report
  const warningLines = [
    ...(warnings.apiTokens > 0 ? [t('apiTokens', { count: warnings.apiTokens })] : []),
    ...warnings.imagesToRebuild.map(device => t('imageRebuild', { name: device.name, image: device.image })),
    ...warnings.skippedDevices.map(device => t('skippedDevice', { name: device.name, message: device.message })),
    ...warnings.reattachDevices.map(device => t('reattach', { name: device.name })),
    ...(warnings.egressRoutes ?? []).map(route => egressRouteWarning(tBackups, route, 'before')),
    ...(warnings.agentHosts ?? []).map(host => tBackups('restoreResult.agentHost', { name: host.name })),
    ...missingGpuWarning(tBackups, warnings.missingRenderDevice),
    ...startsEmptyWarning(tBackups, format, warnings.startsEmpty)
  ]
  return (
    <div className='grid gap-5'>
      <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm'>
        <dt className='text-foreground-muted'>{t('created')}</dt>
        <dd>{formatBackupTime(backup.createdAt, formatters)}</dd>
        <dt className='text-foreground-muted'>{t('madeBy')}</dt>
        <dd>{backup.rebroidVersion}</dd>
        <dt className='text-foreground-muted'>{t('contents')}</dt>
        <dd>{presentation.contentsSummary(backup.options)}</dd>
        <dt className='text-foreground-muted'>{t('passphrase')}</dt>
        <dd>{t(passphraseText(backup))}</dd>
      </dl>
      <RestoredParts report={report} />
      {onlyHere.length > 0 ? (
        <ReportSection
          title={t('onlyHereTitle', { count: onlyHere.length })}
          description={t('onlyHereDescription')}
        >
          <NameList label={t('onlyHereList')}>
            {onlyHere.map(machine => (
              <li
                key={machine.id}
                className='font-medium'
              >
                {machine.name}
              </li>
            ))}
          </NameList>
        </ReportSection>
      ) : null}
      {runningMachines.length > 0 ? (
        <ReportSection
          title={t('runningTitle', { count: runningMachines.length })}
          description={t('runningDescription')}
        >
          <NameList label={t('runningList')}>
            {runningMachines.map(machine => (
              <li key={machine.id}>
                <span className='font-medium'>{machine.name}</span>
                {machine.losesFiles ? <span className='text-warning'>{t('losesFiles')}</span> : null}
              </li>
            ))}
          </NameList>
        </ReportSection>
      ) : null}
      {holdsDeviceData(report) ? (
        <p className='text-sm text-foreground-muted tabular-nums'>
          {t('space', {
            size: formatters.bytes(space.restoredVolumeBytes),
            free: volumesFree(tBackups, formatters, space)
          })}
        </p>
      ) : null}
      {warningLines.length > 0 ? (
        <Notice
          tone='warning'
          title={t('warningsTitle')}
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
  const tBackups = useTranslations('settingsBackups')
  const t = useTranslations('settingsBackups.restoreDialog')
  const formatters = useFormatters()
  const { label, percent, detail } = restoreCheckProgress(tBackups, formatters.bytes, progress)
  return (
    <div className='grid gap-4'>
      <Notice
        tone='info'
        title={t('checkingTitle')}
        description={t('checkingDescription')}
      >
        <div
          className='mt-1 grid gap-1'
          aria-live='polite'
        >
          <p className='text-foreground tabular-nums'>
            {percent === null ? t('checkingPending', { label }) : t('checkingPercent', { label, percent })}
          </p>
          <OperationProgress
            value={percent}
            label={t('checkProgress')}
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
  const tBackups = useTranslations('settingsBackups')
  const t = useTranslations('settingsBackups.restoreDialog')
  const formatters = useFormatters()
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
          // Without device data there is nothing to choose, and what the restore replaces is always kept.
          setKeepCurrentDeviceData(
            !holdsDeviceData(preflight.report) || preflight.report.space.fitsKeepingCurrentDeviceData
          )
          setStep({ kind: 'review', preflightId, report: preflight.report })
          return
        }
        const result = restorePreflightFailure(tBackups, preflight.error)
        setStep(result.retryPassphrase ? { kind: 'passphrase', failure: result } : { kind: 'failed', failure: result })
      } catch (error) {
        if (controller.signal.aborted) return
        const description = failureText.message(error, t('stoppedAnswering'))
        setStep({ kind: 'failed', failure: { title: t('checkFailedTitle'), description } })
      }
    }
    void poll()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [failureText, t, tBackups, api, preflightId, pollIntervalMs])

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
      setFailure(failureText.message(error, t('checkFailed')))
    } finally {
      setPending(false)
    }
  }

  const report = step.kind === 'review' || step.kind === 'confirm' ? step.report : null
  const fits = report !== null && restoreFits(report.space, keepCurrentDeviceData)

  const spaceNeed = report
    ? t('spaceNeed', {
        needed: formatters.bytes(restoreSpaceNeeded(report.space, keepCurrentDeviceData)),
        free: volumesFree(tBackups, formatters, report.space)
      })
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
      setFailure(failureText.message(error, t('restoreFailed')))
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
        {t('cancel')}
      </Button>
    </DialogClose>
  )

  const failureNotice = failure ? (
    <Notice
      tone='danger'
      title={step.kind === 'confirm' ? t('restoreFailedTitle') : t('checkFailedTitle')}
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
          <DialogTitle>{step.kind === 'confirm' ? t('confirmTitle') : t('title')}</DialogTitle>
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
            <p className='text-sm text-foreground-muted'>{t('intro')}</p>
            {asksPassphrase ? (
              <FormField
                label={t('passphrase')}
                layout='vertical'
                required={passphraseRequired}
                description={passphraseRequired ? t('passphraseRequired') : t('passphraseOptional')}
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
              <p className='text-sm'>{t('noPassphrase')}</p>
            )}
            {failureNotice}
            <DialogFooter>
              {cancel}
              <MutationButton
                type='submit'
                pending={pending}
                pendingLabel={t('checking')}
                disabled={!canCheck}
              >
                {t('checkBackup')}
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
              description={t('nothingChanged', { description: step.failure.description })}
            />
            <DialogFooter>
              {cancel}
              <Button
                type='button'
                variant='outline'
                onClick={() => setStep({ kind: 'passphrase' })}
              >
                {t('checkAgain')}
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
                {t('continue')}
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
            <p className='text-sm text-foreground-muted'>{t('confirmIntro')}</p>
            {report && holdsDeviceData(report) ? (
              <FormField
                label={t('keepDeviceData')}
                layout='horizontal'
                description={t('keepDeviceDataDescription', { spaceNeed })}
              >
                <Switch
                  checked={keepCurrentDeviceData}
                  disabled={pending}
                  onCheckedChange={setKeepCurrentDeviceData}
                />
              </FormField>
            ) : null}
            {keepCurrentDeviceData ? null : (
              <Notice
                tone='warning'
                title={t('noRollbackTitle')}
                description={t('noRollbackDescription')}
              />
            )}
            {fits || !report ? null : (
              <Notice
                tone='danger'
                title={t('notEnoughSpace')}
                description={notEnoughSpace(tBackups, formatters, report.space, shortfall, keepCurrentDeviceData)}
              />
            )}
            <div className='grid items-start gap-4 sm:grid-cols-2'>
              <FormField
                label={t('password')}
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
                label={t('confirmationText')}
                layout='vertical'
                required
                description={t.rich('confirmationDescription', {
                  text: restoreConfirmationText,
                  code: chunks => <code className='font-medium text-foreground'>{chunks}</code>
                })}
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
                {t('back')}
              </Button>
              <MutationButton
                type='submit'
                variant='danger'
                pending={pending}
                pendingLabel={t('starting')}
                disabled={!fits || !password || confirmation !== restoreConfirmationText}
              >
                {t('restoreBackup')}
              </MutationButton>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

'use client'

import { Fragment, type ReactNode } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { useApplicationViewerApp } from '@/features/applications/detail/application-viewer-context'
import { applyApplicationPowerAcknowledgement } from '@/features/applications/domain/app-mapper'
import { useApplicationActionRunner } from '@/hooks/use-application-action-runner'
import { requestApplicationStartAction } from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import {
  failureCodeLabel,
  failureOperationLabel,
  failureStageLabel,
  presentApplicationFailure,
  type ApplicationFailureAction
} from '@/shared/model/failures/application-failure'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { AndroidApplicationFailure } from '@/shared/contracts/application'

const configurationLinks: Record<Exclude<ApplicationFailureAction, 'start'>, string> = {
  edit_runtime: 'Edit runtime',
  edit_resources: 'Edit resources',
  open_configuration: 'Open configuration'
}

const StartAgainButton = ({ app, startBlocked }: { app: AppDefinition; startBlocked: boolean }) => {
  const { canStartCurrentApp, setApp } = useApplicationViewerApp()
  return canStartCurrentApp ? (
    <StartAppButton
      app={app}
      setApp={setApp}
      disabled={startBlocked}
    />
  ) : null
}

const StartAppButton = ({
  app,
  setApp,
  disabled = false
}: {
  app: AppDefinition
  setApp: ReturnType<typeof useApplicationViewerApp>['setApp']
  disabled?: boolean
}) => {
  const { isRunningAction, runAction } = useApplicationActionRunner()
  const start = () =>
    runAction(async () => {
      const command = unwrapActionResult(await requestApplicationStartAction(app.id))
      setApp(current => (current?.id === app.id ? applyApplicationPowerAcknowledgement(current, command) : current))
    }, 'Could not start app')

  return (
    <MutationButton
      size='sm'
      pending={isRunningAction}
      pendingLabel='Starting…'
      disabled={disabled}
      onClick={() => void start()}
    >
      <IconPlayerPlay
        aria-hidden
        className='size-4'
      />
      Start app
    </MutationButton>
  )
}

const failureSummary = (failure: AndroidApplicationFailure) =>
  [
    `Operation: ${failureOperationLabel(failure.operation)}`,
    failure.stage ? `Stage: ${failureStageLabel(failure.stage)}` : null,
    `Code: ${failure.code}`,
    failure.exitCode === null ? null : `Exit code: ${failure.exitCode}`,
    `When: ${failure.occurredAt}`,
    failure.cause ? `Earlier failure: ${failure.cause.code} (${failure.cause.occurredAt})` : null,
    failure.technical ? `Technical message: ${failure.technical}` : null
  ]
    .filter(Boolean)
    .join('\n')

const DetailRow = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className='grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-3'>
    <dt className='text-foreground-subtle'>{label}</dt>
    <dd className='min-w-0 text-foreground-muted [overflow-wrap:anywhere]'>{children}</dd>
  </div>
)

/** Labelled facts about a failure, for the notice's details disclosure. */
const ApplicationFailureDetails = ({ failure }: { failure: AndroidApplicationFailure }) => (
  <div className='grid gap-2'>
    <dl className='grid gap-1'>
      <DetailRow label='Operation'>{failureOperationLabel(failure.operation)}</DetailRow>
      {failure.stage ? <DetailRow label='Stage'>{failureStageLabel(failure.stage)}</DetailRow> : null}
      <DetailRow label='Cause'>
        {failureCodeLabel(failure.code)} <span className='font-mono'>({failure.code})</span>
      </DetailRow>
      {failure.exitCode === null ? null : <DetailRow label='Exit code'>{failure.exitCode}</DetailRow>}
      <DetailRow label='When'>
        <DateTimeValue
          value={failure.occurredAt}
          showSeconds
        />
      </DetailRow>
      {failure.cause ? (
        <DetailRow label='Earlier failure'>
          {failureCodeLabel(failure.cause.code)} during {failureOperationLabel(failure.cause.operation).toLowerCase()}
        </DetailRow>
      ) : null}
      {failure.technical ? (
        <DetailRow label='Technical message'>
          <span className='font-mono'>{failure.technical}</span>
        </DetailRow>
      ) : null}
    </dl>
    <CopyButton
      className='w-fit'
      size='sm'
      value={failureSummary(failure)}
      label='Copy details'
    />
  </div>
)

type FailureNoticeProps = {
  app: Pick<AppDefinition, 'id' | 'failure' | 'containerArgs'>
  canDiagnose: boolean
  /** The control that starts the app again, when the viewer may start it. */
  startAction: ReactNode
}

/** A failed app's notice: what happened, what to do next, and the facts on demand. */
export const ApplicationFailureNoticeView = ({ app, canDiagnose, startAction }: FailureNoticeProps) => {
  const presentation = presentApplicationFailure(app.failure, {
    hasContainerCommand: Boolean(app.containerArgs?.trim())
  })
  const configurationHref = `/devices/${encodeURIComponent(app.id)}?view=configuration`

  return (
    <Notice
      tone='danger'
      title={presentation.title}
      description={presentation.description}
      details={app.failure ? <ApplicationFailureDetails failure={app.failure} /> : undefined}
      actions={
        <>
          {presentation.actions.map(action =>
            action === 'start' ? (
              <Fragment key={action}>{startAction}</Fragment>
            ) : (
              <Button
                key={action}
                asChild
                variant='outline'
                size='sm'
              >
                <Link href={configurationHref}>{configurationLinks[action]}</Link>
              </Button>
            )
          )}
          {canDiagnose ? (
            <Button
              asChild
              variant='ghost'
              size='sm'
            >
              <Link href={`/devices/${encodeURIComponent(app.id)}?view=diagnostics`}>Inspect failure</Link>
            </Button>
          ) : null}
        </>
      }
    />
  )
}

export const ApplicationFailureNotice = ({
  app,
  canDiagnose,
  startBlocked = false
}: {
  app: AppDefinition
  canDiagnose: boolean
  /** Disables Start app, such as while the configuration page has unsaved edits. */
  startBlocked?: boolean
}) => (
  <ApplicationFailureNoticeView
    app={app}
    canDiagnose={canDiagnose}
    startAction={
      <StartAgainButton
        app={app}
        startBlocked={startBlocked}
      />
    }
  />
)

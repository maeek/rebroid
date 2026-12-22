'use client'

import { Fragment, type ReactNode } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { useApplicationViewerApp } from '@/features/applications/detail/application-viewer-context'
import { applyApplicationPowerAcknowledgement } from '@/features/applications/domain/app-mapper'
import { useApplicationFailureText } from '@/features/applications/model/application-failure'
import { useApplicationActionRunner } from '@/hooks/use-application-action-runner'
import { requestApplicationStartAction } from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { AndroidApplicationFailure } from '@/shared/contracts/application'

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
  const t = useTranslations('applications.detail.failure')
  const { isRunningAction, runAction } = useApplicationActionRunner()
  const start = () =>
    runAction(async () => {
      const command = unwrapActionResult(await requestApplicationStartAction(app.id))
      setApp(current => {
        // A start that already moved on, or failed, says more than its acceptance.
        if (current?.id !== app.id || current.updatedAt > app.updatedAt) return current
        return applyApplicationPowerAcknowledgement(current, command)
      })
    }, t('startError'))

  return (
    <MutationButton
      size='sm'
      pending={isRunningAction}
      pendingLabel={t('starting')}
      disabled={disabled}
      onClick={() => void start()}
    >
      <IconPlayerPlay
        aria-hidden
        className='size-4'
      />
      {t('start')}
    </MutationButton>
  )
}

type FailureTranslator = ReturnType<typeof useTranslations<'applications.detail.failure'>>

const failureSummary = (
  t: FailureTranslator,
  labels: ReturnType<typeof useApplicationFailureText>,
  failure: AndroidApplicationFailure
) =>
  [
    `${t('operation')}: ${labels.operationLabel(failure.operation)}`,
    failure.stage ? `${t('stage')}: ${labels.stageLabel(failure.stage)}` : null,
    `${t('code')}: ${failure.code}`,
    failure.exitCode === null ? null : `${t('exitCode')}: ${failure.exitCode}`,
    `${t('when')}: ${failure.occurredAt}`,
    failure.cause ? `${t('earlierFailure')}: ${failure.cause.code} (${failure.cause.occurredAt})` : null,
    failure.technical ? `${t('technicalMessage')}: ${failure.technical}` : null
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
const ApplicationFailureDetails = ({ failure }: { failure: AndroidApplicationFailure }) => {
  const t = useTranslations('applications.detail.failure')
  const labels = useApplicationFailureText()
  return (
    <div className='grid gap-2'>
      <dl className='grid gap-1'>
        <DetailRow label={t('operation')}>{labels.operationLabel(failure.operation)}</DetailRow>
        {failure.stage ? <DetailRow label={t('stage')}>{labels.stageLabel(failure.stage)}</DetailRow> : null}
        <DetailRow label={t('cause')}>
          {labels.codeLabel(failure.code)} <span className='font-mono'>{`(${failure.code})`}</span>
        </DetailRow>
        {failure.exitCode === null ? null : <DetailRow label={t('exitCode')}>{failure.exitCode}</DetailRow>}
        <DetailRow label={t('when')}>
          <DateTimeValue
            value={failure.occurredAt}
            showSeconds
          />
        </DetailRow>
        {failure.cause ? (
          <DetailRow label={t('earlierFailure')}>
            {t('earlierFailureValue', {
              code: labels.codeLabel(failure.cause.code),
              operation: labels.operationLabel(failure.cause.operation).toLowerCase()
            })}
          </DetailRow>
        ) : null}
        {failure.technical ? (
          <DetailRow label={t('technicalMessage')}>
            <span className='font-mono'>{failure.technical}</span>
          </DetailRow>
        ) : null}
      </dl>
      <CopyButton
        className='w-fit'
        size='sm'
        value={failureSummary(t, labels, failure)}
        label={t('copyDetails')}
      />
    </div>
  )
}

type FailureNoticeProps = {
  app: Pick<AppDefinition, 'id' | 'failure' | 'containerArgs'>
  canDiagnose: boolean
  /** The control that starts the app again, when the viewer may start it. */
  startAction: ReactNode
}

/** A failed app's notice: what happened, what to do next, and the facts on demand. */
const ApplicationFailureNoticeView = ({ app, canDiagnose, startAction }: FailureNoticeProps) => {
  const t = useTranslations('applications.detail.failure')
  const failureText = useApplicationFailureText()
  const presentation = failureText.present(app.failure, {
    hasContainerCommand: Boolean(app.containerArgs?.trim())
  })
  const configurationHref = appResourceHref(app.id, 'configuration')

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
                <Link href={configurationHref}>{t(`links.${action}`)}</Link>
              </Button>
            )
          )}
          {canDiagnose ? (
            <Button
              asChild
              variant='ghost'
              size='sm'
            >
              <Link href={appResourceHref(app.id, 'diagnostics')}>{t('inspect')}</Link>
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

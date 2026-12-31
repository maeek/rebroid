'use client'

import { useState } from 'react'
import { IconCheck, IconMinus, IconX } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { Timeline, TimelineItem } from '@/components/ui/timeline'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff, sendBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { remoteDesktopProtocolNames } from '@/shared/model/machines/remote-desktop'
import { consoleClosureOf } from '@/shared/ui/console-player/console-session'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { readableFingerprint } from '@/shared/ui/remote-screen/fingerprint'
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'
import type {
  RemoteDesktopAttempt,
  RemoteDesktopAttempts,
  RemoteDesktopCheck
} from '@rebroid/core/contracts/remote-desktops'

/** Nothing reports an attempt, and the screen beside the list may just have made one. */
const attemptsPollMs = 10_000

const stepLooks = {
  passed: { marker: <IconCheck />, tone: 'success' },
  failed: { marker: <IconX />, tone: 'warning' },
  skipped: { marker: <IconMinus />, tone: 'muted' }
} as const

const isStepState = (state: string): state is keyof typeof stepLooks => Object.hasOwn(stepLooks, state)

type DiagnosticsProps = {
  /** The connection in the web app's own API. */
  route: string
  protocol: RemoteDesktopProtocol
  /** The certificate or host key that Rebroid remembers. */
  pinned: string | null
  /** Plain inside a dialog. */
  surface?: 'panel' | 'plain'
}

const CheckResult = ({
  check,
  protocol,
  pinned
}: { check: RemoteDesktopCheck } & Pick<DiagnosticsProps, 'protocol' | 'pinned'>) => {
  const t = useTranslations('remoteScreen')
  const formatters = useFormatters()
  const { problem, steps, connectMs, server, algorithms, fingerprint } = check
  const failedAt = steps.findIndex(({ state }) => state === 'failed')
  // One that the connection does not need says nothing. One after a failure says how far the check came.
  const shown = steps.filter(({ state }, index) => state !== 'skipped' || (failedAt !== -1 && index > failedAt))
  const identityKind = protocol === 'ssh' ? 'hostKey' : 'certificate'
  const protocolName = remoteDesktopProtocolNames[protocol]
  const stepLabel = (step: string) => {
    switch (step) {
      case 'name':
      case 'address':
      case 'port':
        return t(`diagnostics.steps.${step}`)
      case 'protocol':
        return t('diagnostics.steps.protocol', { protocol: protocolName })
      case 'identity':
        return t(`diagnostics.steps.${identityKind}`)
      default:
        return step
    }
  }
  const readable = fingerprint && readableFingerprint(fingerprint)
  const fields: DetailField[] = [
    ...(connectMs === null
      ? []
      : [{ label: t('diagnostics.connectTime'), value: t('diagnostics.milliseconds', { count: connectMs }) }]),
    ...(server ? [{ label: t('diagnostics.server'), value: server, copyValue: server, code: true }] : []),
    ...(algorithms
      ? [
          { label: t('diagnostics.keyExchange'), value: algorithms.keyExchange, code: true },
          { label: t('diagnostics.hostKeyType'), value: algorithms.hostKey, code: true },
          { label: t('diagnostics.cipher'), value: algorithms.cipher, code: true }
        ]
      : []),
    ...(readable
      ? [
          {
            label: t(`diagnostics.${identityKind}`),
            value: pinned ? readable : `${readable}\n${t('diagnostics.notRemembered')}`,
            copyValue: readable,
            code: true,
            fullWidth: true
          }
        ]
      : [])
  ]
  return (
    <div className='grid gap-6'>
      <p
        role='status'
        className='text-sm text-foreground-muted touch:text-base/6'
      >
        {t(problem === null ? 'diagnostics.ready' : 'diagnostics.notReady', {
          when: formatters.dateTime(check.checkedAt)
        })}
      </p>
      <Timeline>
        {shown.map(({ step, state }) => {
          const known = isStepState(state) ? state : 'skipped'
          return (
            <TimelineItem
              key={step}
              {...stepLooks[known]}
            >
              <p className='pt-1.5 text-sm font-medium touch:text-base/6'>
                {stepLabel(step)}
                <span className='font-normal text-foreground-muted'>{` · ${t(`diagnostics.states.${known}`)}`}</span>
              </p>
              {known === 'failed' && problem ? (
                <p className='text-sm text-foreground-muted touch:text-base/6'>
                  {t(`closed.${consoleClosureOf(problem)}`)}
                </p>
              ) : null}
            </TimelineItem>
          )
        })}
      </Timeline>
      {fields.length > 0 ? <DetailFields fields={fields} /> : null}
    </div>
  )
}

const Attempt = ({ attempt: { at, problem, methods } }: { attempt: RemoteDesktopAttempt }) => {
  const t = useTranslations('remoteScreen')
  const formatters = useFormatters()
  return (
    <li className='grid gap-x-4 gap-y-0.5 py-3 text-sm first:pt-0 last:pb-0 sm:grid-cols-[11rem_minmax(0,1fr)] touch:text-base/6'>
      <time
        dateTime={at}
        className='text-foreground-muted tabular-nums'
      >
        {formatters.dateTime(at)}
      </time>
      <div className='grid min-w-0 gap-0.5'>
        <span>{problem === null ? t('diagnostics.opened') : t(`closed.${consoleClosureOf(problem)}`)}</span>
        {problem !== null && methods?.length ? (
          <span className='text-foreground-muted [overflow-wrap:anywhere]'>
            {t('diagnostics.methods', { methods: methods.join(', ') })}
          </span>
        ) : null}
      </div>
    </li>
  )
}

const LastAttempts = ({ route, surface }: Required<Pick<DiagnosticsProps, 'route' | 'surface'>>) => {
  const t = useTranslations('remoteScreen.diagnostics')
  const failure = useFailureText()
  const { data, error } = useQuery({
    queryKey: ['connection-attempts', route],
    queryFn: ({ signal }) => getBff<RemoteDesktopAttempts>(`${route}/attempts`, signal),
    refetchInterval: attemptsPollMs,
    retry: false
  })
  const content = () => {
    if (data?.attempts.length)
      return (
        <ul className='divide-y divide-surface-border'>
          {data.attempts.map((attempt, index) => (
            <Attempt
              key={`${attempt.at} ${index}`}
              attempt={attempt}
            />
          ))}
        </ul>
      )
    if (!data && !error) return <Skeleton className='h-5 w-64 max-w-full' />
    return (
      <p className='text-sm text-foreground-muted touch:text-base/6'>
        {data ? t('noAttempts') : failure.message(error)}
      </p>
    )
  }
  return (
    <Section
      surface={surface}
      title={t('attempts')}
      description={t('attemptsDescription')}
    >
      {content()}
    </Section>
  )
}

/** Why a connection does not open: a check of the computer that signs in to nothing, and what the last attempts met. */
export const ConnectionDiagnostics = ({ route, protocol, pinned, surface = 'panel' }: DiagnosticsProps) => {
  const t = useTranslations('remoteScreen.diagnostics')
  const [check, setCheck] = useState<RemoteDesktopCheck | null>(null)
  const { run, pending } = useAction()
  return (
    <div className='grid gap-6'>
      <Section
        surface={surface}
        headingSpacing={check ? 'default' : 'none'}
        title={t('title')}
        description={t('description')}
        actions={
          <MutationButton
            type='button'
            size='sm'
            variant='secondary'
            pending={pending}
            pendingLabel={t('checking')}
            onClick={() =>
              void run(async () => setCheck(await sendBff<RemoteDesktopCheck>(`${route}/check`, {})), {
                failed: t('failed')
              })
            }
          >
            {t(check ? 'again' : 'run')}
          </MutationButton>
        }
      >
        {check ? (
          <CheckResult
            check={check}
            protocol={protocol}
            pinned={pinned}
          />
        ) : null}
      </Section>
      <LastAttempts
        route={route}
        surface={surface}
      />
    </div>
  )
}

/** The same sections while their page loads. */
export const ConnectionDiagnosticsLoading = () => {
  const t = useTranslations('remoteScreen.diagnostics')
  return (
    <div className='grid gap-6'>
      <Section
        surface='panel'
        headingSpacing='none'
        title={t('title')}
        description={t('description')}
        actions={
          <MutationButton
            type='button'
            size='sm'
            variant='secondary'
            disabled
          >
            {t('run')}
          </MutationButton>
        }
      />
      <Section
        surface='panel'
        title={t('attempts')}
        description={t('attemptsDescription')}
      >
        <Skeleton className='h-5 w-64 max-w-full' />
      </Section>
    </div>
  )
}

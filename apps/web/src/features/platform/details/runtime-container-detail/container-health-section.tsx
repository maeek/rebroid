'use client'

import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { hasSecret } from '@/shared/model/secret-values'
import { Findings, Messages } from '@/shared/ui/findings'
import { MaskedValue } from '@/shared/ui/masked-value/masked-value'
import { OverviewFacts } from '@/shared/ui/overview-facts'
import { PlatformDetailPanel } from '@/shared/ui/platform/platform-detail-panel'
import { CappedCodeBlock } from './capped-code-block'
import { readHealthVerdict } from './container-health'
import type { ContainerHealthCheckRun, ContainerInspectHealth } from '@/shared/model/platform/docker-inspect'

const CheckOutput = ({ output }: { output: string | null }) => {
  const t = useTranslations('platformDetails.container.health')
  if (output === null) return <span className='font-sans text-foreground-muted'>{t('noOutput')}</span>
  if (!hasSecret(output)) return output
  return (
    <MaskedValue
      label={t('output')}
      value={output}
      partly
    />
  )
}

const HealthChecks = ({ runs, openIndex }: { runs: ContainerHealthCheckRun[]; openIndex: number }) => {
  const t = useTranslations('platformDetails.container.health')
  const formatters = useFormatters()
  return (
    <section className='grid gap-2'>
      <h3 className='text-xs font-medium text-foreground-muted touch:text-sm/5'>{t('lastChecks')}</h3>
      <Messages
        messages={runs.map((run, index) => {
          const passed = run.exitCode === 0
          return {
            id: run.start ?? String(index),
            label: passed ? t('passed') : t('failed'),
            tone: passed ? 'success' : 'danger',
            detail: [
              formatters.dateTime(run.start),
              run.durationMs === null ? null : t('took', { duration: formatters.duration(run.durationMs) }),
              // Docker answers -1 for a check that it ended itself, and says why in the output.
              run.exitCode && run.exitCode > 0 ? t('exitCode', { code: run.exitCode }) : null
            ]
              .filter(Boolean)
              .join(' · '),
            text: <CheckOutput output={run.output} />,
            open: index === openIndex
          }
        })}
      />
    </section>
  )
}

/** What the container's own health check found, and why. */
export const ContainerHealthSection = ({ health, running }: { health: ContainerInspectHealth; running: boolean }) => {
  const t = useTranslations('platformDetails.container.health')
  const formatters = useFormatters()
  const { verdict, tone, latestFailure } = readHealthVerdict(health, running)
  const values = { count: health.failingStreak, retries: health.retries }

  return (
    <PlatformDetailPanel
      title={t('title')}
      summary={t(`verdicts.${verdict}.title`)}
    >
      <Findings
        findings={[
          {
            id: verdict,
            tone,
            title: t(`verdicts.${verdict}.title`),
            description: t(`verdicts.${verdict}.description`, values)
          }
        ]}
      />
      <OverviewFacts
        label={t('settings')}
        fields={[
          { label: t('failures'), value: t('failuresOfAllowed', values) },
          { label: t('interval'), value: formatters.uptime(health.intervalMs) },
          { label: t('timeout'), value: formatters.uptime(health.timeoutMs) },
          ...(health.startPeriodMs ? [{ label: t('startPeriod'), value: formatters.uptime(health.startPeriodMs) }] : [])
        ]}
      />
      {health.test ? (
        <CappedCodeBlock
          label={t('test')}
          value={health.test}
        />
      ) : null}
      {health.runs.length ? (
        <HealthChecks
          runs={health.runs}
          openIndex={latestFailure}
        />
      ) : null}
    </PlatformDetailPanel>
  )
}

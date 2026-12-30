'use client'

import type { ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { DetailFields, loadingDetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { OverviewFacts, OverviewFactsLoading } from '@/shared/ui/overview-facts'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { isLocalHost } from './host-model'
import type { DockerEngine } from '@/shared/contracts/platform'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const refreshMs = 30_000

const useDockerEngine = (host: VirtualMachineHost) => {
  const id = isLocalHost(host) ? localDockerHostId : host.id
  const query = usePollingQuery<DockerEngine>(
    ['docker-engine', id],
    ({ signal }) => getBff(`/api/bff/platform/hosts/${encodeURIComponent(id)}/engine`, signal),
    { intervalMs: refreshMs }
  )
  return { id, ...query }
}

/** Short values one below the other, or a word for none. */
const Values = ({ values, none }: { values: string[]; none: string }) =>
  values.length ? (
    <ul>
      {values.map(value => (
        <li key={value}>{value}</li>
      ))}
    </ul>
  ) : (
    <span className='text-foreground-muted'>{none}</span>
  )

const FieldsSection = ({ title, fields }: { title: string; fields?: DetailField[] }) => (
  <SettingsSection title={title}>
    <SettingsBlock>
      <DetailFields
        fields={fields ?? loadingDetailFields(4)}
        loading={!fields}
      />
    </SettingsBlock>
  </SettingsSection>
)

/** What Docker of a host holds and how it is set up, as the engine says it. */
export const HostDockerSection = ({ host }: { host: VirtualMachineHost }) => {
  const t = useTranslations('virtualMachines.hosts.docker')
  const format = useFormatters()
  const intl = useFormatter()
  const failureText = useFailureText()
  const { id, data: engine, error } = useDockerEngine(host)
  if (!engine && error)
    return (
      <Notice
        tone='danger'
        title={t('failed')}
        description={failureText.message(error, t('failedDescription'))}
      />
    )

  const details = engine?.details ?? undefined
  const list = (page: '/admin/docker/containers' | '/admin/docker/images', value: ReactNode) => (
    <ResourceLink href={withQuery(pagePath(page), { host: id })}>{value}</ResourceLink>
  )
  const count = (value: number | null) => (value === null ? '—' : intl.number(value))
  const metrics = details
    ? [
        { label: t('running'), value: list('/admin/docker/containers', count(details.containers.running)) },
        { label: t('stopped'), value: count(details.containers.stopped) },
        { label: t('paused'), value: count(details.containers.paused) },
        { label: t('images'), value: list('/admin/docker/images', count(details.images)) }
      ]
    : []
  const facts: DetailField[] = engine
    ? [
        { label: t('version'), value: engine.serverVersion },
        { label: t('system'), value: engine.operatingSystem },
        { label: t('kernel'), value: engine.kernelVersion },
        { label: t('architecture'), value: engine.architecture },
        { label: t('processors'), value: engine.cpus },
        { label: t('memory'), value: engine.memoryBytes === null ? null : format.bytes(engine.memoryBytes) },
        { label: t('storageDriver'), value: engine.storageDriver },
        { label: t('dataFolder'), value: engine.dataRoot, copyValue: engine.dataRoot ?? undefined, code: true }
      ]
    : []
  const cgroups = [details?.cgroupVersion && `v${details.cgroupVersion}`, details?.cgroupDriver].filter(Boolean)
  const otherRuntimes = details?.runtimes.filter(runtime => runtime !== details.defaultRuntime) ?? []
  const liveRestore = details?.liveRestore ?? null
  const running: DetailField[] | undefined = details && [
    { label: t('defaultRuntime'), value: details.defaultRuntime ?? '—' },
    {
      label: t('otherRuntimes'),
      value: (
        <Values
          values={otherRuntimes}
          none={t('none')}
        />
      )
    },
    { label: t('loggingDriver'), value: details.loggingDriver ?? '—' },
    { label: t('cgroups'), value: cgroups.join(', ') || '—' },
    { label: t('liveRestore'), value: liveRestore === null ? '—' : t(liveRestore ? 'liveRestoreOn' : 'liveRestoreOff') }
  ]
  const security: DetailField[] | undefined = details && [
    {
      label: t('securityOptions'),
      value: (
        <Values
          values={details.securityOptions}
          none={t('none')}
        />
      )
    },
    { label: t('proxy'), value: t(details.usesProxy ? 'proxyUsed' : 'none') },
    {
      label: t('mirrors'),
      value: (
        <Values
          values={details.registryMirrors}
          none={t('none')}
        />
      )
    },
    {
      label: t('insecure'),
      value: (
        <Values
          values={details.insecureRegistries}
          none={t('none')}
        />
      )
    }
  ]
  return (
    <>
      {details?.warnings.length ? (
        <Notice
          tone='warning'
          title={t('warnings')}
          description={
            <Values
              values={details.warnings}
              none=''
            />
          }
        />
      ) : null}
      {engine && !details ? (
        <Notice
          tone='info'
          title={t('oldAgent')}
          description={t('oldAgentDescription')}
        />
      ) : null}
      <SettingsSection title={t('title')}>
        <SettingsBlock>
          {engine ? (
            <OverviewFacts
              label={t('title')}
              metrics={metrics}
              fields={facts}
            />
          ) : (
            <OverviewFactsLoading metrics={4} />
          )}
        </SettingsBlock>
      </SettingsSection>
      {engine && !details ? null : (
        <>
          <FieldsSection
            title={t('containers')}
            fields={running}
          />
          <FieldsSection
            title={t('security')}
            fields={security}
          />
        </>
      )}
    </>
  )
}

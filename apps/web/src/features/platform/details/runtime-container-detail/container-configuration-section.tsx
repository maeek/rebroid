'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { hasSecret, isSecretVariable } from '@/shared/model/secret-values'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { ShowSecretsSwitch, variableField } from '@/shared/ui/masked-value/masked-value'
import { PlatformDetailPanel, PlatformDetailPanelsLoading } from '@/shared/ui/platform/platform-detail-panel'
import { PlatformLabelsSection } from '../platform-labels-section'
import { CappedCodeBlock } from './capped-code-block'
import type { PlatformContainerDetails } from '@/shared/contracts/platform'
import type { ContainerInspect } from '@/shared/model/platform/docker-inspect'

type Container = PlatformContainerDetails['container']

const CommandPanel = ({ container, inspect }: { container: Container; inspect: ContainerInspect }) => {
  const t = useTranslations('platformDetails.container.configuration')
  const tCommon = useTranslations('common.values')
  const [secretsShown, setSecretsShown] = useState(false)
  // Without the parts, there is still the line that Docker lists.
  const command = inspect.command ?? (inspect.entrypoint ? null : container.command.trim() || null)
  // The first word is the program, unless the entrypoint is.
  const argumentCount = inspect.argumentCount - (inspect.entrypoint ? 0 : 1)
  const secrets = [inspect.entrypoint, command].some(part => part && hasSecret(part))
  return (
    <PlatformDetailPanel
      title={t('command.title')}
      summary={inspect.entrypoint || command ? t('command.summary') : tCommon('none')}
      actions={
        secrets ? (
          <ShowSecretsSwitch
            shown={secretsShown}
            onShownChange={setSecretsShown}
          />
        ) : undefined
      }
    >
      {inspect.entrypoint ? (
        <CappedCodeBlock
          label={t('command.entrypoint')}
          value={inspect.entrypoint}
          secretsShown={secretsShown}
        />
      ) : null}
      {command ? (
        <CappedCodeBlock
          label={t('command.command')}
          meta={argumentCount > 0 ? t('command.argumentCount', { count: argumentCount }) : undefined}
          value={command}
          secretsShown={secretsShown}
        />
      ) : null}
      <DetailFields
        fields={[
          ...(command ? [] : [{ label: t('command.command'), value: tCommon('none') }]),
          { label: t('command.user'), value: inspect.user ?? t('command.imageDefault') },
          {
            label: t('command.workingDir'),
            value: inspect.workingDir ?? t('command.imageDefault'),
            code: inspect.workingDir !== null
          },
          ...(inspect.hostname
            ? [{ label: t('command.hostname'), value: inspect.hostname, copyValue: inspect.hostname, code: true }]
            : [])
        ]}
      />
    </PlatformDetailPanel>
  )
}

/** What the container may do beyond an ordinary one, and what was taken from it. */
const RightsPanel = ({ inspect }: { inspect: ContainerInspect }) => {
  const t = useTranslations('platformDetails.container.configuration.rights')
  const list = (label: string, values: string[]): DetailField[] =>
    values.length ? [{ label, value: values.join(', '), code: true }] : []
  const fields: DetailField[] = [
    ...(inspect.privileged ? [{ label: t('privileged'), value: t('privilegedValue') }] : []),
    ...(inspect.readOnlyRootfs ? [{ label: t('files'), value: t('readOnlyFiles') }] : []),
    ...(inspect.hostNamespaces.length
      ? [
          {
            label: t('sharedWithHost'),
            value: inspect.hostNamespaces.map(namespace => t(`namespaces.${namespace}`)).join(', ')
          }
        ]
      : []),
    ...list(t('capabilitiesAdded'), inspect.capabilitiesAdded),
    ...list(t('capabilitiesDropped'), inspect.capabilitiesDropped),
    ...list(t('devices'), inspect.devices),
    ...list(t('securityOptions'), inspect.securityOptions)
  ]
  return (
    <PlatformDetailPanel
      title={t('title')}
      phoneOpen={fields.length > 0}
      summary={fields.length ? fields.map(field => field.label).join(', ') : t('ordinary')}
    >
      {fields.length ? (
        <DetailFields fields={fields} />
      ) : (
        <p className='text-sm text-foreground-muted'>{t('ordinary')}</p>
      )}
    </PlatformDetailPanel>
  )
}

const EnvironmentPanel = ({ env }: { env: ContainerInspect['env'] }) => {
  const t = useTranslations('platformDetails')
  const [secretsShown, setSecretsShown] = useState(false)
  return (
    <PlatformDetailPanel
      title={t('container.configuration.environment.title')}
      phoneOpen={false}
      summary={t('container.configuration.environment.count', { count: env.length })}
      actions={
        env.some(variable => isSecretVariable(variable.name, variable.value)) ? (
          <ShowSecretsSwitch
            shown={secretsShown}
            onShownChange={setSecretsShown}
          />
        ) : undefined
      }
    >
      {env.length ? (
        <DetailFields
          fields={env.map(variable =>
            variableField({ ...variable, shown: secretsShown, empty: t('labels.emptyValue') })
          )}
        />
      ) : (
        <p className='text-sm text-foreground-muted'>{t('container.configuration.environment.empty')}</p>
      )}
    </PlatformDetailPanel>
  )
}

const IdentityPanel = ({ container }: { container: Container }) => {
  const t = useTranslations('platformDetails.container.configuration.identity')
  const formatters = useFormatters()
  const otherNames = container.names.slice(1)
  return (
    <PlatformDetailPanel
      title={t('title')}
      phoneOpen={false}
      summary={container.shortId}
    >
      <DetailFields
        fields={[
          { label: t('id'), value: container.id, copyValue: container.id, code: true, fullWidth: true },
          { label: t('created'), value: formatters.dateTime(container.createdAt) },
          ...(container.component ? [{ label: t('component'), value: container.component }] : []),
          ...(otherNames.length ? [{ label: t('otherNames'), value: otherNames.join(', '), code: true }] : [])
        ]}
      />
    </PlatformDetailPanel>
  )
}

/** How the container was created: what it runs, with which rights, and its variables and labels. */
export const ContainerConfigurationSection = ({
  container,
  inspect
}: {
  container: Container
  inspect: ContainerInspect
}) => (
  <>
    <CommandPanel
      container={container}
      inspect={inspect}
    />
    <RightsPanel inspect={inspect} />
    <EnvironmentPanel env={inspect.env} />
    <PlatformLabelsSection
      labels={container.labels}
      resource='container'
    />
    <IdentityPanel container={container} />
  </>
)

export const ContainerConfigurationLoading = () => {
  const t = useTranslations('platformDetails.container.configuration')
  return <PlatformDetailPanelsLoading titles={[t('command.title'), t('rights.title'), t('environment.title')]} />
}

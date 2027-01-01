'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { readImageInspect, type ImageInspect } from '@/shared/model/platform/docker-inspect'
import { platformResourceViewHref } from '@/shared/model/platform/platform-resource-view'
import { androidImageRuntime } from '@/shared/model/runtime-image/runtime-image-metadata'
import { hasSecret } from '@/shared/model/secret-values'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { ShowSecretsSwitch } from '@/shared/ui/masked-value/masked-value'
import { PlatformDetailPanel, PlatformDetailPanelsLoading } from '@/shared/ui/platform/platform-detail-panel'
import { InspectTabLink } from './inspect-tab-link'
import { PlatformLabelsSection } from './platform-labels-section'
import { CappedCodeBlock } from './runtime-container-detail/capped-code-block'
import { VariablesPanel } from './variables-panel'
import type { PlatformImageDetails, PlatformInventoryImage } from '@/shared/contracts/platform'
import type { RuntimeImageResolution } from '@rebroid/core/android/redroid-runtime'
import type { Route } from 'next'

export type ImageOnHost = PlatformImageDetails & { hostId: string }

/** What a container of this image starts with. */
const ContainerDefaultsPanel = ({ inspect }: { inspect: ImageInspect }) => {
  const t = useTranslations('platformDetails.image.config')
  const tCommon = useTranslations('common.values')
  const [secretsShown, setSecretsShown] = useState(false)
  const { entrypoint, command } = inspect
  return (
    <PlatformDetailPanel
      title={t('title')}
      summary={t('summary')}
      actions={
        [entrypoint, command].some(part => part && hasSecret(part)) ? (
          <ShowSecretsSwitch
            shown={secretsShown}
            onShownChange={setSecretsShown}
          />
        ) : undefined
      }
    >
      <p className='text-sm text-foreground-muted'>{t('description')}</p>
      {entrypoint ? (
        <CappedCodeBlock
          label={t('entrypoint')}
          value={entrypoint}
          secretsShown={secretsShown}
        />
      ) : null}
      {command ? (
        <CappedCodeBlock
          label={t('command')}
          value={command}
          secretsShown={secretsShown}
        />
      ) : null}
      <DetailFields
        fields={[
          ...(inspect.user ? [{ label: t('user'), value: inspect.user, code: true }] : []),
          ...(inspect.workingDir ? [{ label: t('workingDir'), value: inspect.workingDir, code: true }] : []),
          {
            label: t('exposedPorts'),
            value: inspect.exposedPorts.join(', ') || tCommon('none'),
            code: inspect.exposedPorts.length > 0
          },
          ...(inspect.volumes.length ? [{ label: t('volumes'), value: inspect.volumes.join(', '), code: true }] : [])
        ]}
      />
    </PlatformDetailPanel>
  )
}

const AndroidPanel = ({ runtime: { metadata, source } }: { runtime: RuntimeImageResolution }) => {
  const t = useTranslations('platformDetails.image.runtime')
  const tCommon = useTranslations('common.values')
  const spoofing = metadata.signatureSpoofing
  const summary = metadata.androidVersion ? t('androidVersionValue', { version: metadata.androidVersion }) : undefined
  return (
    <PlatformDetailPanel
      title={t('title')}
      phoneOpen={false}
      summary={summary}
    >
      <DetailFields
        fields={[
          { label: t('androidVersion'), value: metadata.androidVersion ?? tCommon('unknown') },
          ...(metadata.architecture ? [{ label: t('architecture'), value: metadata.architecture }] : []),
          { label: t('gms'), value: t(`gmsModes.${metadata.gmsMode}`) },
          ...(spoofing === 'not_applicable' ? [] : [{ label: t('spoofing'), value: t(`spoofingStates.${spoofing}`) }]),
          { label: t('source'), value: t(`sources.${source}`) }
        ]}
      />
    </PlatformDetailPanel>
  )
}

const ReferencesPanel = ({ image }: { image: PlatformInventoryImage }) => {
  const t = useTranslations('platformDetails.image')
  const tCommon = useTranslations('common.values')
  const list = (label: string, references: string[]): DetailField => ({
    label,
    value: references.join('\n') || tCommon('none'),
    copyValue: references.join('\n') || undefined,
    code: references.length > 0,
    fullWidth: true
  })
  return (
    <PlatformDetailPanel
      title={t('references')}
      phoneOpen={false}
      summary={t('referencesSummary', { tags: image.repoTags.length, digests: image.repoDigests.length })}
    >
      <DetailFields
        fields={[
          list(t('tags', { count: image.repoTags.length }), image.repoTags),
          list(t('digests', { count: image.repoDigests.length }), image.repoDigests),
          { label: t('id'), value: image.id, copyValue: image.id, code: true, fullWidth: true }
        ]}
      />
    </PlatformDetailPanel>
  )
}

/** What Android the image holds. Devices run on Rebroid's own host, so only there does it matter. */
export const androidRuntimeOf = ({ hostId, image }: Pick<ImageOnHost, 'hostId' | 'image'>) =>
  isLocalDockerHost(hostId) ? androidImageRuntime(image) : null

/** What the image was built with, and all the names it goes by. */
export const ImageConfiguration = ({ details, path }: { details: ImageOnHost; path: Route }) => {
  const t = useTranslations('platformDetails.image')
  const inspect = readImageInspect(details.inspect)
  const runtime = androidRuntimeOf(details)
  return (
    <>
      <ContainerDefaultsPanel inspect={inspect} />
      {inspect.env.length ? (
        <VariablesPanel
          title={t('environment')}
          summary={t('variableCount', { count: inspect.env.length })}
          variables={inspect.env}
        />
      ) : null}
      {runtime ? <AndroidPanel runtime={runtime} /> : null}
      <ReferencesPanel image={details.image} />
      <PlatformLabelsSection
        labels={details.image.labels}
        resource='image'
      />
      <InspectTabLink href={platformResourceViewHref(path, 'inspect')} />
    </>
  )
}

export const ImageConfigurationLoading = () => {
  const t = useTranslations('platformDetails.image')
  return <PlatformDetailPanelsLoading titles={[t('config.title'), t('environment'), t('references')]} />
}

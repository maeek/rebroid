'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { useFormatters } from '@/lib/use-formatters'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { glanceUrl } from '@/shared/model/platform/glance-url'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsFailed,
  DataGridDetailsItem,
  DataGridDetailsList,
  DataGridDetailsLoading,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { useDetailsRead } from '@/shared/ui/data-grid/use-details-read'
import { ResourceLink } from '@/shared/ui/resource-link'
import { noNetworking } from '../details/network-topology/network-topology-model'
import { ContainerStateStatus } from './runtime-containers-table-parts'
import { imageDeviceHref } from './runtime-images-section-model'
import type { OnDockerHost, PlatformInventoryImage, PlatformNetwork, PlatformVolume } from '@/shared/contracts/platform'
import type { GlanceContainer, ImageGlance, NetworkGlance, VolumeGlance } from '@/shared/contracts/platform-glance'

const Code = ({ children }: { children: ReactNode }) => <code className='text-xs'>{children}</code>

/** Containers that use a resource, each with its state. */
const Containers = <Container extends Pick<GlanceContainer, 'id' | 'name'> & { state?: string }>({
  hostId,
  containers,
  failed = false,
  detail
}: {
  hostId: string
  /** The state is missing while it is being read. */
  containers: readonly Container[]
  failed?: boolean
  detail?: (container: Container) => ReactNode
}) => (
  <DataGridDetailsList items={containers}>
    {container => (
      <DataGridDetailsItem
        key={container.id}
        detail={detail?.(container)}
        aside={
          container.state ? (
            <ContainerStateStatus state={container.state} />
          ) : (
            !failed && <Skeleton className='h-4 w-16' />
          )
        }
      >
        <ResourceLink href={containerResourceHref({ hostId, id: container.id })}>{container.name}</ResourceLink>
      </DataGridDetailsItem>
    )}
  </DataGridDetailsList>
)

/** What uses an image, what a container made from it starts with, and all of its names. */
export const RuntimeImageDetails = ({ image }: { image: OnDockerHost<PlatformInventoryImage> }) => {
  const t = useTranslations('platform.images.details')
  const tImage = useTranslations('platformDetails.image')
  const { data: glance, failed } = useDetailsRead<ImageGlance>(glanceUrl('images', image), String(image.containers))
  const unused = image.applications.length === 0 && glance?.containers.length === 0
  const configuration = glance && [
    { label: tImage('platform'), value: [glance.os, glance.architecture].filter(Boolean).join('/') },
    { label: tImage('layers'), value: glance.layers },
    { label: tImage('config.exposedPorts'), value: glance.exposedPorts.join(', ') },
    { label: tImage('config.entrypoint'), value: glance.entrypoint && <Code>{glance.entrypoint}</Code> },
    { label: tImage('config.command'), value: glance.command && <Code>{glance.command}</Code> },
    { label: tImage('config.workingDir'), value: glance.workingDir && <Code>{glance.workingDir}</Code> },
    { label: tImage('config.user'), value: glance.user },
    { label: tImage('config.volumes'), value: glance.volumes.length > 0 && <Code>{glance.volumes.join(', ')}</Code> },
    {
      label: tImage('environment'),
      value: glance.variableCount > 0 && tImage('variableCount', { count: glance.variableCount })
    }
  ]
  return (
    <>
      <DataGridDetailsSection title={tImage('usedBy')}>
        {image.applications.length > 0 ? (
          <DataGridDetailsList items={image.applications}>
            {application => (
              <DataGridDetailsItem
                key={application.id}
                aside={t('device')}
              >
                <ResourceLink href={imageDeviceHref(application.id)}>{application.name}</ResourceLink>
              </DataGridDetailsItem>
            )}
          </DataGridDetailsList>
        ) : null}
        {glance?.containers.length ? (
          <Containers
            hostId={image.hostId}
            containers={glance.containers}
          />
        ) : null}
        {glance || failed ? null : <DataGridDetailsLoading rows={Math.min(Math.max(image.containers, 1), 4)} />}
        {unused ? <p className='text-sm text-foreground-muted'>{tImage('unused')}</p> : null}
        {failed ? <DataGridDetailsFailed /> : null}
      </DataGridDetailsSection>
      {failed ? null : (
        <DataGridDetailsSection title={tImage('config.title')}>
          {configuration ? (
            <DataGridDetailsFacts>
              {configuration.map(({ label, value }) =>
                value ? (
                  <DataGridDetailsFact
                    key={label}
                    label={label}
                  >
                    {value}
                  </DataGridDetailsFact>
                ) : null
              )}
            </DataGridDetailsFacts>
          ) : (
            <DataGridDetailsLoading rows={5} />
          )}
        </DataGridDetailsSection>
      )}
      {image.repoTags.length > 1 ? (
        <DataGridDetailsSection title={t('names')}>
          <DataGridDetailsList items={image.repoTags}>
            {name => (
              <DataGridDetailsItem key={name}>
                <Code>{name}</Code>
              </DataGridDetailsItem>
            )}
          </DataGridDetailsList>
        </DataGridDetailsSection>
      ) : null}
    </>
  )
}

/** The containers of a network with their addresses, and how it was created. */
export const RuntimeNetworkDetails = ({ network }: { network: OnDockerHost<PlatformNetwork> }) => {
  const t = useTranslations('platform.networks.details')
  const tNetwork = useTranslations('platformDetails.network')
  const tValues = useTranslations('platformDetails.values')
  const formatters = useFormatters()
  const { data: glance, failed } = useDetailsRead<NetworkGlance>(
    glanceUrl('networks', network),
    network.containers.join()
  )
  const yesNo = (value: boolean) => (value ? t('yes') : t('no'))
  // A swarm network names containers that Docker does not list here.
  const empty = glance ? glance.containers.length === 0 : network.containers.length === 0
  return (
    <>
      <DataGridDetailsSection title={tNetwork('attachedContainers')}>
        {empty ? <p className='text-sm text-foreground-muted'>{tNetwork('noContainers')}</p> : null}
        {glance && !empty ? (
          <Containers
            hostId={network.hostId}
            containers={glance.containers}
            detail={({ address }) => address && <span className='font-mono'>{address}</span>}
          />
        ) : null}
        {glance || failed || empty ? null : <DataGridDetailsLoading rows={Math.min(network.containers.length, 5)} />}
        {failed && !empty ? <DataGridDetailsFailed /> : null}
      </DataGridDetailsSection>
      <DataGridDetailsSection title={t('title')}>
        <DataGridDetailsFacts>
          <DataGridDetailsFact label={tNetwork('outboundTraffic')}>
            {network.internal || noNetworking(network) ? tValues('blocked') : tValues('allowed')}
          </DataGridDetailsFact>
          {glance && glance.interContainer !== null ? (
            <DataGridDetailsFact label={tNetwork('interContainer')}>
              {glance.interContainer ? tValues('allowed') : tValues('blocked')}
            </DataGridDetailsFact>
          ) : null}
          {glance && glance.ipv6 !== null ? (
            <DataGridDetailsFact label={tNetwork('ipv6')}>
              {glance.ipv6 ? tValues('on') : tValues('off')}
            </DataGridDetailsFact>
          ) : null}
          {glance?.ipRanges.length ? (
            <DataGridDetailsFact label={tNetwork('ipRange')}>
              <span className='font-mono text-xs'>{glance.ipRanges.join(', ')}</span>
            </DataGridDetailsFact>
          ) : null}
          <DataGridDetailsFact label={t('attachable')}>{yesNo(network.attachable)}</DataGridDetailsFact>
          {network.createdAt ? (
            <DataGridDetailsFact label={t('created')}>{formatters.dateTime(network.createdAt)}</DataGridDetailsFact>
          ) : null}
        </DataGridDetailsFacts>
      </DataGridDetailsSection>
    </>
  )
}

/** Which containers mount a volume and where, and where its files are on the host. */
export const RuntimeVolumeDetails = ({ volume }: { volume: OnDockerHost<PlatformVolume> }) => {
  const t = useTranslations('platform.volumes.details')
  const tVolume = useTranslations('platformDetails.volume')
  const tStorage = useTranslations('platformDetails.container.storage')
  const { data: glance, failed } = useDetailsRead<VolumeGlance>(
    glanceUrl('volumes', { hostId: volume.hostId, id: volume.name }),
    volume.containers.map(container => container.id).join()
  )
  // The list knows the names, so they are there before the rest.
  const containers: readonly (Pick<GlanceContainer, 'id' | 'name'> & Partial<VolumeGlance['containers'][number]>)[] =
    glance?.containers ?? volume.containers
  return (
    <>
      <DataGridDetailsSection title={tVolume('mountedBy')}>
        {containers.length > 0 ? (
          <Containers
            hostId={volume.hostId}
            containers={containers}
            failed={failed}
            detail={({ mounts }) =>
              mounts?.map(({ destination, writable }) => (
                <div key={destination}>
                  <span className='font-mono'>{destination}</span>
                  {writable ? null : ` · ${tStorage('readOnly')}`}
                </div>
              ))
            }
          />
        ) : (
          <p className='text-sm text-foreground-muted'>{tVolume('noContainers')}</p>
        )}
      </DataGridDetailsSection>
      <DataGridDetailsSection title={t('title')}>
        {glance || failed ? null : <DataGridDetailsLoading rows={1} />}
        {failed ? <DataGridDetailsFailed /> : null}
        <DataGridDetailsFacts>
          {glance ? (
            <DataGridDetailsFact label={tVolume('mountpoint')}>
              {glance.mountpoint ? <Code>{glance.mountpoint}</Code> : tVolume('notReported')}
            </DataGridDetailsFact>
          ) : null}
          {volume.scope === 'local' ? null : (
            <DataGridDetailsFact label={t('scope')}>{volume.scope}</DataGridDetailsFact>
          )}
          {volume.profile ? <DataGridDetailsFact label={t('profile')}>{volume.profile}</DataGridDetailsFact> : null}
        </DataGridDetailsFacts>
      </DataGridDetailsSection>
    </>
  )
}

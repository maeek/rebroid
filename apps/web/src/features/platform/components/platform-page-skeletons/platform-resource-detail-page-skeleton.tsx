'use client'

import { useRouteSection } from '@/hooks/use-route-section'
import { networkHref } from '@/shared/model/container-resource-href'
import { platformResourceSections, volumeResourceSections } from '@/shared/model/platform/platform-resource-view'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeImagePageContent } from '../../details/runtime-image-detail'
import { RuntimeNetworkPageContent } from '../../details/runtime-network-detail'
import { RuntimeVolumePageContent } from '../../details/runtime-volume-detail'
import { useSeenResource } from '../../hooks/use-seen-resource'
import { imageHref } from '../runtime-images-section-model'
import { volumeHref } from '../runtime-volumes-section-model'
import type { OnDockerHost, PlatformInventoryImage, PlatformNetwork, PlatformVolume } from '@/shared/contracts/platform'

export const RuntimeNetworkDetailPageLoading = () => {
  const seen = useSeenResource<OnDockerHost<PlatformNetwork>>('networks', (network, id) => network.id === id)
  return (
    <StandardPage className='gap-2'>
      <RuntimeNetworkPageContent
        loading
        hostId={seen?.hostId}
        hostName={seen?.hostName}
        known={seen?.row}
        path={seen ? networkHref(seen) : undefined}
        view={useRouteSection(platformResourceSections)}
      />
    </StandardPage>
  )
}

export const RuntimeImageDetailPageLoading = () => {
  const seen = useSeenResource<OnDockerHost<PlatformInventoryImage>>(
    'images',
    (image, id) => image.id === id || image.repoTags.includes(id)
  )
  return (
    <StandardPage className='gap-2'>
      <RuntimeImagePageContent
        loading
        hostName={seen?.hostName}
        known={seen?.row}
        path={seen ? imageHref(seen) : undefined}
        view={useRouteSection(platformResourceSections)}
      />
    </StandardPage>
  )
}

export const RuntimeVolumeDetailPageLoading = () => {
  const seen = useSeenResource<OnDockerHost<PlatformVolume>>('volumes', (volume, name) => volume.name === name)
  return (
    <StandardPage className='gap-2'>
      <RuntimeVolumePageContent
        loading
        name={seen?.id}
        hostName={seen?.hostName}
        known={seen?.row}
        path={seen ? volumeHref({ hostId: seen.hostId, name: seen.id }) : undefined}
        view={useRouteSection(volumeResourceSections)}
      />
    </StandardPage>
  )
}

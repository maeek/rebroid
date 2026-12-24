import { containerResourceHref } from '@/shared/model/container-resource-href'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { ServiceContainer } from '@/shared/contracts/diagnostics'
import type { DetailField } from '@/shared/ui/detail-fields'

/** `label` defaults to English until the calling features pass their translated label. */
export const serviceContainerField = (container: ServiceContainer, label = 'Container name'): DetailField => ({
  label,
  value: (
    <ResourceLink
      href={containerResourceHref({ hostId: localDockerHostId, id: container.id })}
      prefetch={false}
      className='touch:inline-flex touch:min-h-11 touch:items-center'
    >
      {container.name}
    </ResourceLink>
  ),
  code: true,
  copyValue: container.name
})

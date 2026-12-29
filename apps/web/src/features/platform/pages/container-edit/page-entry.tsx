import { readPlatformContainerSettingsAction } from '@/server/orchestrator/platform/container-actions'
import { ContainerEditPage, ContainerEditUnavailable } from '../../details/container-edit/container-edit-page'
import { ReplacedContainer } from '../../details/container-edit/replaced-container'
import { readDockerHostName } from '../docker-host-name.server'
import { RuntimeDetailUnavailable } from '../runtime-detail-unavailable'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** The form for the settings of a container, which are read each time the page opens. */
export async function ContainerEditPageEntry(container: DockerResourceRef) {
  const { hostId, id } = container
  const [settings, hostName] = await Promise.all([
    readPlatformContainerSettingsAction(container),
    readDockerHostName(hostId)
  ])
  if (settings.ok) {
    const name = settings.data.values?.name ?? id.slice(0, 12)
    return (
      <ContainerEditPage
        key={`${hostId}/${id}`}
        container={container}
        name={hostName ? `${name} · ${hostName}` : name}
        settings={settings.data}
      />
    )
  }
  if (settings.error.code !== 'not_found') return <ContainerEditUnavailable failure={settings.error} />
  return (
    <>
      <ReplacedContainer {...container} />
      <RuntimeDetailUnavailable
        failure={{ kind: 'missing', requestId: settings.error.requestId }}
        page='/admin/docker/containers/[hostId]/[id]/edit'
        resource='container'
      />
    </>
  )
}

import { describe, expect, it } from 'vitest'
import {
  containerResourceHref,
  containerResourcePage,
  networkHref,
  readContainerResourceView
} from './container-resource-href'
import { localDockerHostId } from './platform/docker-host'

const remoteHostId = '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90'

describe('links to Docker resources', () => {
  it('keeps the host of a container in the address of every section', () => {
    expect(containerResourceHref({ hostId: localDockerHostId, id: 'web' })).toBe('/admin/docker/containers/local/web')
    expect(containerResourceHref({ hostId: remoteHostId, id: 'web' }, 'logs')).toBe(
      `/admin/docker/containers/${remoteHostId}/web/logs`
    )
    expect(containerResourcePage('inspect')).toBe('/admin/docker/containers/[hostId]/[id]/inspect')
  })

  it('reads the section from the address, and shows the overview for an unknown one', () => {
    for (const section of ['networks', 'storage', 'configuration'] as const)
      expect(readContainerResourceView(section)).toBe(section)
    expect(readContainerResourceView('unknown')).toBe('overview')
    expect(readContainerResourceView(undefined)).toBe('overview')
  })

  it('tells networks of the same id on two hosts apart', () => {
    expect(networkHref({ hostId: localDockerHostId, id: 'net/1' })).toBe('/admin/docker/networks/local/net%2F1')
    expect(networkHref({ hostId: remoteHostId, id: 'net/1' })).toBe(`/admin/docker/networks/${remoteHostId}/net%2F1`)
  })
})

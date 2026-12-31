import { findSeen, forgetSeen } from '../seen-pages'
import type { DockerHostsRead } from '@/shared/contracts/platform'
import type { QueryClient } from '@tanstack/react-query'

export type DockerListResource = 'containers' | 'images' | 'networks' | 'volumes'

/** The name under which `seen-pages` keeps the list of one kind of Docker resource. */
export const dockerListName = (resource: DockerListResource) => `docker-${resource}`

/** A row that somebody saw in a list a moment ago, so that its own page has a name and a state from the start. */
export const findSeenDockerRow = <Row>(
  client: QueryClient,
  resource: DockerListResource,
  matches: (row: Row) => boolean
) => findSeen<{ rows: Row[] }, Row>(client, dockerListName(resource), ({ rows }) => rows.find(matches))

const resources: readonly DockerListResource[] = ['containers', 'images', 'networks', 'volumes']

/** The hosts as the last list named them, which decide whether a list has a column for them. */
export const findSeenDockerHosts = (client: QueryClient) =>
  resources
    .map(resource =>
      findSeen<DockerHostsRead, DockerHostsRead['hosts']>(client, dockerListName(resource), ({ hosts }) => hosts)
    )
    .find(hosts => hosts !== undefined) ?? []

/** After a resource is gone, so that its list does not show it once more. */
export const forgetDockerList = (client: QueryClient, resource: DockerListResource) =>
  forgetSeen(client, dockerListName(resource))

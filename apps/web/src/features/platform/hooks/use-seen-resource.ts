'use client'

import { useQueryClient } from '@tanstack/react-query'
import { usePathname } from 'next/navigation'
import {
  findSeenDockerHosts,
  findSeenDockerRow,
  type DockerListResource
} from '@/shared/model/platform/seen-docker-lists'

/**
 * What is known about a Docker resource while its page still loads: its host and id from the address, and its row from
 * a list that showed it, which has its name and state. The page itself is never remembered, because the output of
 * inspect holds the values of environment variables.
 */
export const useSeenResource = <Row extends { hostId: string }>(
  resource: DockerListResource,
  matches: (row: Row, id: string) => boolean
) => {
  const client = useQueryClient()
  // /admin/docker/<resource>/[hostId]/[id], and the section.
  const [hostId, id] = usePathname()
    .split('/')
    .slice(4, 6)
    .map(segment => decodeURIComponent(segment))
  if (!hostId || !id) return null
  const hosts = findSeenDockerHosts(client)
  return {
    hostId,
    id,
    hostName: hosts.length > 1 ? (hosts.find(host => host.id === hostId)?.name ?? null) : null,
    row: findSeenDockerRow<Row>(client, resource, row => row.hostId === hostId && matches(row, id))
  }
}

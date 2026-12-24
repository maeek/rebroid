import 'server-only'
import { readDockerHostList } from '@/server/orchestrator/platform/docker-hosts'

/** The host's name for the trail of a resource page. Null with one Docker host, and when the hosts cannot be read. */
export const readDockerHostName = async (hostId: string) => {
  const hosts = await readDockerHostList().catch(() => [])
  return hosts.length > 1 ? (hosts.find(host => host.id === hostId)?.name ?? null) : null
}

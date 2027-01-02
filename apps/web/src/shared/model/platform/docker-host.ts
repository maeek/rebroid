import type { DockerHostsRead, DockerResourceRef } from '@/shared/contracts/platform'

/** The id of the host Rebroid runs on. Every other host has a UUID. */
export const localDockerHostId = 'local'

/** What Rebroid's own host is called until somebody renames it. */
export const defaultLocalHostName = 'This host'

export const isLocalDockerHost = (hostId: string) => hostId === localDockerHostId

/** Key of a list row. The same image, or a volume of the same name, can be on several hosts. */
export const dockerRowId = ({ hostId, id }: DockerResourceRef) => `${hostId}/${id}`

/** Text about a list row that also names its host while the list covers more than one. */
export const withHostName = (
  { hosts }: Pick<DockerHostsRead, 'hosts'>,
  { hostName }: { hostName: string },
  text: string
) => (hosts.length > 1 ? `${text} · ${hostName}` : text)

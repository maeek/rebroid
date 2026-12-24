import type { DockerResourceRef } from '@/shared/contracts/platform'

/** The id of the host Rebroid runs on. Every other host has a UUID. */
export const localDockerHostId = 'local'

export const isLocalDockerHost = (hostId: string) => hostId === localDockerHostId

/** Key of a list row. The same image, or a volume of the same name, can be on several hosts. */
export const dockerRowId = ({ hostId, id }: DockerResourceRef) => `${hostId}/${id}`

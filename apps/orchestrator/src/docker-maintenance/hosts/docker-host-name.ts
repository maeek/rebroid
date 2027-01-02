import type { DockerHostsPort } from '../../docker/contracts/docker-hosts.port';

/** How a job names a host, or its id when it is gone. */
export const dockerHostNameOf = async (
  hosts: Pick<DockerHostsPort, 'list'>,
  hostId: string,
) => (await hosts.list()).find(({ id }) => id === hostId)?.name ?? hostId;

import type { DockerContainerAccessPort } from '../../../docker/contracts/docker-container-access.port';
import type { DockerHostsPort } from '../../../docker/contracts/docker-hosts.port';
import type { DockerPlatformContainersPort } from '../../../docker/contracts/docker-platform-containers.port';
import type { DockerPlatformImagesPort } from '../../../docker/contracts/docker-platform-images.port';
import { HostEnginesService } from '../host-engines.service';

/** The engines of Rebroid's own host and others, over the parts of the ports that a test needs. */
export const hostEnginesOver = ({
  containers = {},
  images = {},
  hosts = {},
}: {
  containers?: object;
  images?: object;
  hosts?: object;
}) =>
  new HostEnginesService(
    containers as DockerPlatformContainersPort,
    images as DockerPlatformImagesPort,
    {
      markOwnServices: (rows: unknown) => Promise.resolve(rows),
    } as unknown as DockerContainerAccessPort,
    hosts as DockerHostsPort,
  );

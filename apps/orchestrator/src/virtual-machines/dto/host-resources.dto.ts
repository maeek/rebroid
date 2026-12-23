import type { HostResources } from '@rebroid/core/virtual-machines/hosts';
import type { HostResources as HostSample } from '@rebroid/libvirt-adapter/contracts';

export const hostResourcesDto = (resources: HostSample): HostResources => ({
  collectedAt: new Date(resources.collectedAtMs).toISOString(),
  cpuCount: resources.cpuCount,
  cpu: { ...resources.cpu },
  memory: { ...resources.memory },
});

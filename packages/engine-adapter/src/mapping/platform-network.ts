import type Dockerode from 'dockerode';
import type { PlatformNetwork } from '../contracts/platform';
import { resourceLabels } from '../contracts/resource-labels';
import { isString } from './docker-names';

export const platformNetworkOf = (
  inspect: Dockerode.NetworkInspectInfo,
): PlatformNetwork => {
  const ipamConfig = inspect.IPAM?.Config ?? [];
  return {
    id: inspect.Id,
    shortId: inspect.Id.slice(0, 12),
    name: inspect.Name,
    driver: inspect.Driver,
    scope: inspect.Scope,
    createdAt: inspect.Created ?? null,
    internal: Boolean(inspect.Internal),
    attachable: Boolean(inspect.Attachable),
    ingress: Boolean(inspect.Ingress),
    labels: inspect.Labels ?? {},
    managed: inspect.Labels?.[resourceLabels.managed] === 'true',
    containers: Object.keys(inspect.Containers ?? {}),
    subnets: ipamConfig.map((item) => item.Subnet).filter(isString),
    gateways: ipamConfig.map((item) => item.Gateway).filter(isString),
  };
};

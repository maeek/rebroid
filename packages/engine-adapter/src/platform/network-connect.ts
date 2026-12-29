import {
  fixedAddressProblem,
  type FixedAddressProblem,
  type IpVersion,
} from '@rebroid/core/contracts/docker-values';
import type Dockerode from 'dockerode';
import { EngineError } from '../contracts/engine-error';
import type { NetworkConnection } from '../contracts/engine-ports';
import { DockerErrorClassifier } from '../engine/docker-error-classifier';
import { platformNetworkOf } from '../mapping/platform-network';

const errors = new DockerErrorClassifier();
const defaultBridgeOption = 'com.docker.network.bridge.default_bridge';

const isDefaultBridge = ({ Name, Options }: Dockerode.NetworkInspectInfo) =>
  Name === 'bridge' || Options?.[defaultBridgeOption] === 'true';

/** Networks that are not one container's to join. */
const networkRefusal = (network: Dockerode.NetworkInspectInfo) => {
  const { name, driver, scope, attachable, ingress, managed } =
    platformNetworkOf(network);
  if (managed)
    return 'Rebroid manages this network and decides which containers are on it.';
  if (driver === 'host' || driver === 'null')
    return `A container uses the ${name} network alone and from its creation. Choose another network.`;
  if (ingress)
    return `Docker Swarm uses ${name} for the ports of its services. Choose another network.`;
  if (scope === 'swarm' && !attachable)
    return `Only services of Docker Swarm can use ${name}. Choose another network.`;
  return null;
};

/** Such a container has no networks of its own that another could be added to. */
const modeRefusal = (mode: string, container: string) => {
  if (mode === 'host')
    return `${container} uses the network of its host directly, so it cannot join another one.`;
  if (mode === 'none')
    return `${container} was created without a network, so it cannot join one.`;
  if (/^(?:container|ns):/.test(mode))
    return `${container} uses the network of another container. Connect that container instead.`;
  return null;
};

/** Why this container must not join this network, on every host. */
export const networkConnectRefusal = (
  network: Dockerode.NetworkInspectInfo,
  container: { name: string; inspect: Dockerode.ContainerInspectInfo },
): string | null =>
  networkRefusal(network) ??
  modeRefusal(container.inspect.HostConfig?.NetworkMode ?? '', container.name);

const addressMessages: Record<
  FixedAddressProblem,
  (address: string, network: string, version: IpVersion) => string
> = {
  'not-an-address': (address, _network, version) =>
    `${address} is not an IPv${version} address.`,
  'no-subnet': (_address, network, version) =>
    `${network} has no IPv${version} subnet, so a fixed IPv${version} address is not possible there.`,
  'outside-subnets': (address, network) =>
    `${address} is outside the subnets of ${network}.`,
  reserved: (address, network) =>
    `${address} is reserved in ${network}, because it is the first or last address of its subnet.`,
  gateway: (address, network) => `${address} is the gateway of ${network}.`,
};

/** Why the network cannot give what is asked for. */
export const connectionRefusal = (
  network: Dockerode.NetworkInspectInfo,
  { ipv4Address, ipv6Address, aliases }: NetworkConnection,
): string | null => {
  const { name, subnets, gateways } = platformNetworkOf(network);
  if (isDefaultBridge(network)) {
    if (ipv4Address !== null || ipv6Address !== null)
      return `Docker chooses the addresses on ${name} itself. Leave the address empty, or use a network of your own.`;
    if (aliases.length > 0)
      return `Containers on ${name} cannot find each other by name. Leave the other names empty, or use a network of your own.`;
  }
  for (const [address, version] of [
    [ipv4Address, 4],
    [ipv6Address, 6],
  ] as const) {
    if (address === null) continue;
    const problem = fixedAddressProblem(address, version, {
      subnets,
      gateways,
    });
    if (problem) return addressMessages[problem](address, name, version);
  }
  return null;
};

export const endpointSettingsOf = ({
  ipv4Address,
  ipv6Address,
  aliases,
}: NetworkConnection) =>
  ({
    ...((ipv4Address !== null || ipv6Address !== null) && {
      IPAMConfig: {
        ...(ipv4Address !== null && { IPv4Address: ipv4Address }),
        ...(ipv6Address !== null && { IPv6Address: ipv6Address }),
      },
    }),
    ...(aliases.length > 0 && { Aliases: aliases }),
    // The rest of the type is what an engine answers.
  }) as Dockerode.EndpointSettings;

export const alreadyAttached = (container: string, network: string) =>
  `${container} is already attached to ${network}. Refresh to see its current networks.`;

/** A refusal of the engine in words that say what to do about it. */
export const connectFailure = (
  error: unknown,
  { container, network }: { container: string; network: string },
) => {
  const messageOf = () => {
    if (errors.isDockerNotFound(error)) return null;
    if (errors.isContainerAlreadyConnectedToNetwork(error))
      return alreadyAttached(container, network);
    if (errors.isHostPortInUse(error))
      return `A port that ${container} publishes is already in use on the host.`;
    if (errors.isNetworkAddressInUse(error))
      return `This address is already in use on ${network}. Choose another one.`;
    if (errors.isSubnetNotConfigured(error))
      return `Docker chose the subnet of ${network} itself, so it gives no fixed address there. Leave the address empty.`;
    if (errors.isAddressOutsideSubnets(error))
      return `${network} does not give out this address. Choose one inside its subnet and its range for containers.`;
    return null;
  };
  const message = messageOf();
  return message
    ? new EngineError('conflict', message, { cause: error })
    : error;
};

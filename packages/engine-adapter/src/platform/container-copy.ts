import type { ContainerCopy } from '@rebroid/core/contracts/docker';
import type Dockerode from 'dockerode';
import { withoutUnnamedVolumes } from './container-changes';
import type { ContainerReplacement } from './container-replacement';

type Omission = ContainerCopy['leftOut'][number];
type Endpoint = Partial<Dockerode.EndpointSettings> & {
  MacAddress?: string;
};

const composeLabelPrefix = 'com.docker.compose.';
export const composeProjectLabel = `${composeLabelPrefix}project`;

const omission = (
  kind: Omission['kind'],
  value: string,
  network: string | null = null,
): Omission => ({ kind, value, network });

/** What one container alone can have on a network. */
const omissionsOf = (
  network: string,
  { IPAMConfig, MacAddress, Aliases }: Endpoint,
  originalName: string,
): Omission[] => [
  ...Object.values(
    (IPAMConfig ?? {}) as Record<string, string | string[] | undefined>,
  )
    .flat()
    .flatMap((address) =>
      address ? omission('address', address, network) : [],
    ),
  ...(MacAddress ? [omission('mac-address', MacAddress, network)] : []),
  // Nobody misses the name of the original on its copy.
  ...(Aliases ?? [])
    .filter((alias) => alias !== originalName)
    .map((alias) => omission('alias', alias, network)),
];

/**
 * A container like another one that can run beside it. With the same aliases it
 * would be sent a part of what the original is asked, and with the labels of
 * Compose it would count as the original's.
 */
export const copyOf = (
  { create, connect }: ContainerReplacement,
  originalName: string,
  /** Whether a copy may be on this network. */
  isJoinable: (network: string) => boolean,
): { copy: ContainerReplacement; leftOut: Omission[] } => {
  const {
    Hostname,
    MacAddress,
    Labels = {},
    NetworkingConfig,
    HostConfig,
    ...rest
  } = create as Dockerode.ContainerCreateOptions & { MacAddress?: string };
  const [first] = Object.entries(NetworkingConfig?.EndpointsConfig ?? {}).map(
    ([network, endpoint]) => ({ network, endpoint }),
  );
  const endpoints = [...(first ? [first] : []), ...connect].map(
    ({ network, endpoint }) => ({ network, endpoint: endpoint as Endpoint }),
  );
  const joined = endpoints.filter(({ network }) => isJoinable(network));
  const [newFirst, ...others] = joined.map(({ network, endpoint }) => {
    const {
      IPAMConfig: _addresses,
      MacAddress: _macAddress,
      Aliases: _aliases,
      ...kept
    } = endpoint;
    return { network, endpoint: kept as Dockerode.EndpointSettings };
  });
  const hasNewFirst =
    first !== undefined && first.network !== newFirst?.network;
  const project = Labels[composeProjectLabel];

  const copy = withoutUnnamedVolumes({
    ...rest,
    Labels: Object.fromEntries(
      Object.entries(Labels).filter(
        ([name]) => !name.startsWith(composeLabelPrefix),
      ),
    ),
    HostConfig: {
      ...HostConfig,
      ...(hasNewFirst && { NetworkMode: newFirst?.network ?? 'none' }),
    },
    ...(newFirst && {
      NetworkingConfig: {
        EndpointsConfig: { [newFirst.network]: newFirst.endpoint },
      },
    }),
  });
  return {
    copy: { create: copy, connect: others },
    leftOut: [
      ...endpoints
        .filter(({ network }) => !isJoinable(network))
        .map(({ network }) => omission('network', network)),
      ...joined.flatMap(({ network, endpoint }) =>
        omissionsOf(network, endpoint, originalName),
      ),
      ...(MacAddress ? [omission('mac-address', MacAddress)] : []),
      ...(Hostname ? [omission('hostname', Hostname)] : []),
      ...(project ? [omission('compose-project', project)] : []),
    ],
  };
};

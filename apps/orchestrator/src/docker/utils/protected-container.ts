import { ownMountsOf, type OwnMounts } from '@rebroid/engine-adapter';
import type { PlatformContainer } from '@rebroid/engine-adapter/contracts';
import type Dockerode from 'dockerode';
import { isRebroidServiceImage } from '../egress/utils/egress-resources';

const rebroidLabelPrefix = 'com.rebroid.';
const composeProjectLabel = 'com.docker.compose.project';
const maxJoinDepth = 3;

/** What the rules below read, from an inspect or from a row of the container list. */
export interface ContainerFacts {
  id: string;
  name: string;
  hostname: string | null;
  labels: Record<string, string>;
  image: string;
  /** Network, process and IPC modes. The list only knows the network mode. */
  namespaceModes: string[];
}

export const factsOfInspect = (
  inspect: Dockerode.ContainerInspectInfo,
): ContainerFacts => ({
  id: inspect.Id,
  name: inspect.Name.replace(/^\//, ''),
  hostname: inspect.Config?.Hostname || null,
  labels: inspect.Config?.Labels ?? {},
  image: inspect.Config?.Image ?? '',
  namespaceModes: [
    inspect.HostConfig?.NetworkMode,
    inspect.HostConfig?.PidMode,
    inspect.HostConfig?.IpcMode,
  ].filter((mode): mode is string => Boolean(mode)),
});

/** The container's own name. A link adds aliases such as `/web/db` for the container `db`. */
export const ownNameOf = (names: readonly string[]) =>
  names
    .map((name) => name.replace(/^\//, ''))
    .find((name) => name && !name.includes('/')) ?? null;

export const factsOfListed = (
  container: Dockerode.ContainerInfo,
): ContainerFacts => ({
  id: container.Id,
  name: ownNameOf(container.Names ?? []) ?? '',
  hostname: null,
  labels: container.Labels ?? {},
  image: container.Image,
  namespaceModes: [container.HostConfig?.NetworkMode].filter(Boolean),
});

/** The same for a row of the ports of an engine, which say nothing of namespaces. */
export const factsOfRow = (
  row: Pick<PlatformContainer, 'id' | 'names' | 'labels' | 'image'>,
): ContainerFacts => ({
  id: row.id,
  name: ownNameOf(row.names) ?? '',
  hostname: null,
  labels: row.labels,
  image: row.image,
  namespaceModes: [],
});

export const composeProjectOf = ({ labels }: Pick<ContainerFacts, 'labels'>) =>
  labels[composeProjectLabel] || null;

/** What identifies Rebroid on this engine. */
export interface RebroidIdentity {
  /** The orchestrator's own container, or null when it does not run in one. */
  container:
    | ({
        id: string;
        hostname: string;
        composeProject: string | null;
      } & OwnMounts)
    | null;
  displaySidecar: { id?: string; name: string };
}

export type ProtectionReason =
  | 'orchestrator'
  | 'label'
  | 'compose-project'
  | 'service-image'
  | 'display-sidecar'
  | 'joined';

const ownProtection = (
  container: ContainerFacts,
  { container: own, displaySidecar }: RebroidIdentity,
): ProtectionReason | null => {
  if (own && (container.id === own.id || container.hostname === own.hostname))
    return 'orchestrator';
  if (
    Object.keys(container.labels).some((label) =>
      label.startsWith(rebroidLabelPrefix),
    )
  )
    return 'label';
  if (own?.composeProject && composeProjectOf(container) === own.composeProject)
    return 'compose-project';
  if (isRebroidServiceImage(container.image)) return 'service-image';
  if (
    container.name === displaySidecar.name ||
    (displaySidecar.id && container.id.startsWith(displaySidecar.id))
  )
    return 'display-sidecar';
  return null;
};

/**
 * Why a container belongs to Rebroid, or null when it does not. A container
 * that shares a namespace with a protected one is protected too, and so is one
 * whose partner `lookup` cannot find: a restart or a command would reach both.
 */
export const protectionOf = async (
  container: ContainerFacts,
  rebroid: RebroidIdentity,
  lookup: (reference: string) => Promise<ContainerFacts | null>,
  depth = 0,
): Promise<ProtectionReason | null> => {
  const own = ownProtection(container, rebroid);
  if (own) return own;
  for (const mode of container.namespaceModes) {
    if (!mode.startsWith('container:')) continue;
    if (depth === maxJoinDepth) return 'joined';
    const joined = await lookup(mode.slice('container:'.length));
    if (!joined || (await protectionOf(joined, rebroid, lookup, depth + 1)))
      return 'joined';
  }
  return null;
};

/** The orchestrator's own container, as the rules above need it. */
export const rebroidContainerOf = (
  inspect: Dockerode.ContainerInspectInfo,
  hostname: string,
): NonNullable<RebroidIdentity['container']> => ({
  id: inspect.Id,
  hostname,
  composeProject: composeProjectOf(factsOfInspect(inspect)),
  ...ownMountsOf(inspect),
});

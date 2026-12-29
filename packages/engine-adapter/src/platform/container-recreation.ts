import type {
  ContainerChanges,
  ContainerCopy,
  ContainerSettings,
  CopyContainer,
} from '@rebroid/core/contracts/docker';
import {
  hostPortsClash,
  type HostPort,
} from '@rebroid/core/contracts/docker-values';
import type Dockerode from 'dockerode';
import { EngineError } from '../contracts/engine-error';
import { lastingUpdateRefusal, swarmLabel } from '../contracts/update-refusal';
import {
  changeableSettingsOf,
  publishedPortsOf,
  unnamedVolumesOf,
  withChanges,
} from './container-changes';
import { composeProjectLabel, copyOf } from './container-copy';
import {
  replacementOf,
  type ContainerReplacement,
  type ImageDefaults,
} from './container-replacement';

type Inspect = Dockerode.ContainerInspectInfo;

/** What the engine knows that decides how a container can be created again. */
export interface RecreationFacts {
  inspect: Inspect;
  /** What the image it was created from brings, or null when that is gone. */
  oldImage: ImageDefaults | null;
  /** The image that has the name of its own now, or null when none has it. */
  image: { id: string; config: ImageDefaults | null } | null;
  /** All containers of the host. */
  containers: Dockerode.ContainerInfo[];
  /** Names of those that live in a namespace of this one. */
  partners: string[];
  cpus: number | null;
  memoryBytes: number | null;
}

const swarmRefusal =
  'Docker Swarm runs this container. Change its service instead.';

export const containerNameOf = ({ Id, Name }: Inspect) =>
  Name?.replace(/^\//, '') || Id;

const conflict = (message: string) => new EngineError('conflict', message);

export const isSameImage = (one: string, other: string) =>
  one.replace(/^sha256:/, '') === other.replace(/^sha256:/, '');

const lastingEditRefusal = ({ Config, HostConfig }: Inspect) => {
  if (Config.Labels?.[swarmLabel]) return swarmRefusal;
  return HostConfig.AutoRemove
    ? 'This container is removed when it stops, so it cannot be edited.'
    : null;
};

/** Why another container cannot take the place of this one, by its own state. */
export const replacementRefusal = (
  inspect: Inspect,
  kind: 'update' | 'edit',
) => {
  const { State } = inspect;
  const lasting =
    kind === 'edit'
      ? lastingEditRefusal(inspect)
      : lastingUpdateRefusal(inspect);
  if (lasting !== null) return lasting;
  if (State.Paused) return 'This container is paused. Resume it first.';
  if (State.Restarting || State.Dead)
    return `This container keeps failing. Stop it before you ${kind} it.`;
  return null;
};

/** Whether a container uses the network, the processes or the memory of another one. */
export const isPartnerOf = (
  { HostConfig }: Pick<Inspect, 'HostConfig'>,
  { Id, Name }: Pick<Inspect, 'Id' | 'Name'>,
) => {
  const references = [Id, Name.replace(/^\//, '')].map(
    (one) => `container:${one}`,
  );
  const { NetworkMode, PidMode, IpcMode } = HostConfig ?? {};
  return [NetworkMode, PidMode, IpcMode].some(
    (mode) => mode !== undefined && references.includes(mode),
  );
};

/** Its partners would lose it, because they name this container by its id. */
export const partnersRefusal = (
  partners: readonly string[],
  kind: 'update' | 'edit',
) => {
  if (partners.length === 0) return null;
  const verb = kind === 'edit' ? 'Change' : 'Update';
  return `Other containers use the network or processes of this one: ${partners.join(', ')}. ${verb} them together, with the tool that created them.`;
};

const missingImage = ({ Config }: Inspect) =>
  `The image ${Config.Image} is no longer on this host. Pull it first.`;

const missingImageRefusal = ({ image, inspect }: RecreationFacts) =>
  image === null ? missingImage(inspect) : null;

const editRefusalOf = (facts: RecreationFacts) =>
  replacementRefusal(facts.inspect, 'edit') ??
  partnersRefusal(facts.partners, 'edit') ??
  missingImageRefusal(facts);

const copyRefusalOf = (facts: RecreationFacts) =>
  facts.inspect.Config.Labels?.[swarmLabel]
    ? swarmRefusal
    : missingImageRefusal(facts);

const refuse = (refusal: string | null) => {
  if (refusal !== null) throw conflict(refusal);
};

const hasMoved = ({ image, inspect }: RecreationFacts) =>
  image !== null && !isSameImage(image.id, inspect.Image);

/**
 * The image a new container gets. It is always asked for by its name, because
 * one that is created from an id or a digest could never be updated.
 */
const imageFor = (facts: RecreationFacts, acceptNewImage: boolean) => {
  const { image, inspect } = facts;
  if (image === null) throw conflict(missingImage(inspect));
  if (hasMoved(facts) && !acceptNewImage)
    throw conflict(
      `The name ${inspect.Config.Image} belongs to another image by now, and the new container would get that one. Agree to it first.`,
    );
  return image;
};

const refuseTakenPorts = (
  wanted: readonly HostPort[],
  others: Dockerode.ContainerInfo[],
) => {
  for (const { Names, Id, State, Ports } of others) {
    if (State === 'exited' || State === 'created' || State === 'dead') continue;
    for (const { IP, PublicPort, Type } of Ports ?? []) {
      const taken = {
        protocol: Type,
        hostIp: IP || null,
        hostPort: PublicPort || null,
      };
      if (wanted.some((port) => hostPortsClash(port, taken)))
        throw conflict(
          `Port ${PublicPort} of the host is already in use by ${Names[0]?.slice(1) ?? Id.slice(0, 12)}. Choose another one.`,
        );
    }
  }
};

export interface PlannedEdit {
  /** The image the new container has to get. */
  imageId: string;
  /** Builds it from the container as it is then. */
  build(now: Inspect, name: string): ContainerReplacement;
}

/** Refuses an edit that cannot work before anything of the container is touched. */
export const plannedEdit = (
  facts: RecreationFacts,
  changes: ContainerChanges,
  acceptNewImage: boolean,
): PlannedEdit => {
  refuse(editRefusalOf(facts));
  const image = imageFor(facts, acceptNewImage);
  const build = (now: Inspect, name: string): ContainerReplacement => {
    const { create, connect } = replacementOf(
      now,
      facts.oldImage,
      image.id,
      name,
    );
    return {
      create: withChanges(create, changes, {
        image: image.config,
        cpus: facts.cpus,
      }),
      connect,
    };
  };
  const { inspect, containers } = facts;
  const { create } = build(inspect, containerNameOf(inspect));
  if (changes.ports && inspect.State.Running)
    refuseTakenPorts(
      publishedPortsOf(create),
      containers.filter(({ Id }) => Id !== inspect.Id),
    );
  return { imageId: image.id, build };
};

export interface PlannedCopy extends ContainerReplacement {
  imageId: string;
  leftOut: ContainerCopy['leftOut'];
}

export const plannedCopy = (
  facts: RecreationFacts,
  { name, start, changes, acceptNewImage }: CopyContainer,
  isJoinable: (network: string) => boolean,
): PlannedCopy => {
  refuse(copyRefusalOf(facts));
  const image = imageFor(facts, acceptNewImage);
  const { inspect, oldImage, containers, cpus } = facts;
  if (containers.some(({ Names }) => Names.includes(`/${name}`)))
    throw conflict('Another container already has this name.');
  const original = replacementOf(inspect, oldImage, image.id, name);
  const { copy, leftOut } = copyOf(
    original,
    containerNameOf(inspect),
    isJoinable,
  );
  const create = withChanges(copy.create, changes, {
    image: image.config,
    cpus,
  });
  if (start) refuseTakenPorts(publishedPortsOf(create), containers);
  const originalVolumes = unnamedVolumesOf(original.create);
  return {
    create,
    connect: copy.connect,
    imageId: image.id,
    leftOut: [
      ...leftOut,
      ...unnamedVolumesOf(create)
        .filter((target) => originalVolumes.includes(target))
        .map((value) => ({ kind: 'volume' as const, value, network: null })),
    ],
  };
};

/** What the form of an edit or a copy starts from. */
export const containerSettingsOf = (
  facts: RecreationFacts,
): ContainerSettings => {
  const { inspect, oldImage, image, cpus, memoryBytes } = facts;
  const editRefusal = editRefusalOf(facts);
  const copyRefusal = copyRefusalOf(facts);
  if (editRefusal !== null && copyRefusal !== null)
    return { editRefusal, copyRefusal, values: null };
  const { create } = replacementOf(
    inspect,
    oldImage,
    image?.id ?? inspect.Image,
    containerNameOf(inspect),
  );
  return {
    editRefusal,
    copyRefusal,
    values: {
      name: containerNameOf(inspect),
      running: inspect.State.Running,
      composeProject: inspect.Config.Labels?.[composeProjectLabel] ?? null,
      image: {
        reference: inspect.Config.Image,
        hasMoved: hasMoved(facts),
        ports: Object.keys(oldImage?.ExposedPorts ?? {}),
        labels: Object.keys(oldImage?.Labels ?? {}),
        volumes: Object.keys(oldImage?.Volumes ?? {}),
      },
      ...changeableSettingsOf(create, oldImage),
      host: { cpus, memoryBytes },
    },
  };
};

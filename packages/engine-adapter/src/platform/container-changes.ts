import type {
  ContainerChanges,
  ContainerMountInput,
  ContainerPortInput,
  ContainerSettingValues,
} from '@rebroid/core/contracts/docker';
import {
  hostPortsClash,
  isMountSource,
  mountTargetPattern,
  nanoCpusPerCpu,
  portProtocols,
  type ContainerMountType,
} from '@rebroid/core/contracts/docker-values';
import type Dockerode from 'dockerode';
import { posix } from 'node:path';
import { EngineError } from '../contracts/engine-error';
import type { ImageDefaults } from './container-replacement';

type Create = Dockerode.ContainerCreateOptions;
type HostConfig = Dockerode.HostConfig;
type MountSetting = NonNullable<HostConfig['Mounts']>[number];

/** What a container is created with, and where. */
export interface ChangeSurroundings {
  /** What its image brings, or null when that is not known. */
  image: ImageDefaults | null;
  /** How many CPUs its host has, or null when that is not known. */
  cpus: number | null;
}

const bytesPerMegabyte = 1024 * 1024;
const defaultCpuPeriod = 100_000;

const refuse = (message: string): never => {
  throw new EngineError('refused', message);
};

const cleanPath = (path: string) =>
  posix.normalize(path).replace(/(.)\/+$/, '$1');

// Environment

const variableOf = (entry: string) => {
  const [name] = entry.split('=', 1);
  return [name, entry.slice(name.length + 1)] as const;
};

const environmentOf = (
  own: readonly string[] | undefined,
  image: ImageDefaults | null,
): ContainerSettingValues['env'] => {
  const brought = new Map((image?.Env ?? []).map(variableOf));
  const all = new Map([...brought, ...(own ?? []).map(variableOf)]);
  return [...all].map(([name, value]) => ({
    name,
    value,
    imageValue: brought.get(name) ?? null,
  }));
};

const withEnvironment = (
  create: Create,
  { set, remove }: NonNullable<ContainerChanges['env']>,
  image: ImageDefaults | null,
): Create => {
  const own = (create.Env ?? []).map((entry) => ({
    entry,
    name: variableOf(entry)[0],
  }));
  const brought = new Set((image?.Env ?? []).map((one) => variableOf(one)[0]));
  const fixed = remove.find(
    (name) =>
      brought.has(name) &&
      !Object.hasOwn(set, name) &&
      !own.some((variable) => variable.name === name),
  );
  if (fixed !== undefined)
    refuse(`The image sets ${fixed}, so it can be changed but not removed.`);
  const isKept = (name: string) =>
    !remove.includes(name) && !Object.hasOwn(set, name);
  return {
    ...create,
    Env: [
      ...own.filter(({ name }) => isKept(name)).map(({ entry }) => entry),
      ...Object.entries(set).map(([name, value]) => `${name}=${value}`),
    ],
  };
};

// Ports

interface PortBinding {
  HostIp?: string;
  HostPort?: string;
}

const isProtocol = (value: string): value is ContainerPortInput['protocol'] =>
  portProtocols.some((protocol) => protocol === value);

/** A published port, or null for a range, which is not offered for a change. */
const publishedPortOf = (
  key: string,
  { HostIp, HostPort = '' }: PortBinding,
): ContainerPortInput | null => {
  const [containerPort, protocol = 'tcp'] = key.split('/');
  if (!/^\d+$/.test(containerPort) || !/^\d*$/.test(HostPort)) return null;
  if (!isProtocol(protocol)) return null;
  return {
    containerPort: Number(containerPort),
    protocol,
    hostIp: HostIp || null,
    hostPort: Number(HostPort) || null,
  };
};

const portEntriesOf = ({ PortBindings }: HostConfig) =>
  Object.entries(
    (PortBindings ?? {}) as Record<string, PortBinding[] | null>,
  ).flatMap(([key, bindings]) =>
    (bindings ?? []).map((binding) => ({
      key,
      binding,
      port: publishedPortOf(key, binding),
    })),
  );

/** The ports a container is created with, without those in a range. */
export const publishedPortsOf = ({ HostConfig = {} }: Create) =>
  portEntriesOf(HostConfig).flatMap(({ port }) => port ?? []);

const rangeText = (key: string, { HostIp, HostPort }: PortBinding) =>
  [HostIp, HostPort, key].filter(Boolean).join(':');

/** Why a container with this network mode has no ports of its own. */
const portsRefusalOf = ({ NetworkMode = '' }: HostConfig) => {
  if (NetworkMode === 'host')
    return 'This container uses the network of its host directly, so it publishes no ports.';
  if (NetworkMode === 'none')
    return 'This container has no network, so it publishes no ports.';
  if (NetworkMode.startsWith('container:'))
    return 'This container uses the network of another container. Publish the ports there.';
  return null;
};

const withPorts = (create: Create, ports: ContainerPortInput[]): Create => {
  const { HostConfig = {}, ExposedPorts } = create;
  const refusal = portsRefusalOf(HostConfig);
  if (refusal !== null && ports.length > 0) refuse(refusal);
  const twice = ports.find((port, index) =>
    ports.slice(0, index).some((other) => hostPortsClash(port, other)),
  );
  if (twice) refuse(`Two ports use port ${twice.hostPort} of the host.`);

  const entries = portEntriesOf(HostConfig);
  const bindings: Record<string, PortBinding[]> = {};
  const publish = (key: string, binding: PortBinding) =>
    (bindings[key] ??= []).push(binding);
  for (const { key, binding, port } of entries)
    if (port === null) publish(key, binding);
  for (const { containerPort, protocol, hostIp, hostPort } of ports)
    publish(`${containerPort}/${protocol}`, {
      HostIp: hostIp ?? '',
      HostPort: hostPort === null ? '' : String(hostPort),
    });

  // The engine publishes only a port that is exposed too.
  const exposed: Record<string, object> = { ...ExposedPorts };
  for (const { key } of entries) delete exposed[key];
  for (const key of Object.keys(bindings)) exposed[key] = {};
  return {
    ...create,
    ExposedPorts: exposed,
    HostConfig: { ...HostConfig, PortBindings: bindings },
  };
};

// Mounts

/** Where a mount is written down, with what it means. */
type MountEntry = {
  target: string;
  /** Null for a mount that is not offered for a change. */
  mount: ContainerMountInput | null;
} & (
  | { place: 'Binds'; bind: string }
  | { place: 'Mounts'; setting: MountSetting }
  | { place: 'Tmpfs'; options: string }
);

/** A volume that nobody named has an id as its name. */
const isUnnamedVolume = (name: string | undefined) =>
  !name || /^[0-9a-f]{64}$/.test(name);

const describedMount = (
  type: string,
  from: string | undefined,
  target: string,
  readOnly: boolean,
): ContainerMountInput | null => {
  const described = (
    known: ContainerMountType,
    source: string | null,
  ): ContainerMountInput | null =>
    isMountSource(known, source) && mountTargetPattern.test(target)
      ? { type: known, source, target, readOnly }
      : null;
  if (type === 'bind') return described('bind', from ? cleanPath(from) : null);
  if (type === 'volume')
    return described('volume', isUnnamedVolume(from) ? null : (from ?? null));
  return type === 'tmpfs' ? described('tmpfs', null) : null;
};

const optionsOf = (text: string) => text.split(',').filter(Boolean);

/** Access is one of the options of a bind and of a `tmpfs`. */
const withAccess = (options: string, readOnly: boolean) =>
  [
    readOnly ? 'ro' : 'rw',
    ...optionsOf(options).filter((option) => !/^r[ow]$/.test(option)),
  ].join(',');

const mountEntriesOf = ({ Binds, Mounts, Tmpfs }: HostConfig): MountEntry[] => [
  ...(Binds ?? []).map((bind): MountEntry => {
    const [source, path = '', options = ''] = bind.split(':');
    const target = cleanPath(path);
    return {
      place: 'Binds',
      bind,
      target,
      mount: describedMount(
        source.startsWith('/') ? 'bind' : 'volume',
        source,
        target,
        optionsOf(options).includes('ro'),
      ),
    };
  }),
  ...(Mounts ?? []).map((setting): MountEntry => {
    const target = cleanPath(setting.Target);
    return {
      place: 'Mounts',
      setting,
      target,
      mount: describedMount(
        setting.Type,
        setting.Source,
        target,
        setting.ReadOnly ?? false,
      ),
    };
  }),
  ...Object.entries((Tmpfs ?? {}) as Record<string, string>).map(
    ([path, options]): MountEntry => {
      const target = cleanPath(path);
      return {
        place: 'Tmpfs',
        options,
        target,
        mount: describedMount(
          'tmpfs',
          undefined,
          target,
          optionsOf(options).includes('ro'),
        ),
      };
    },
  ),
];

/** As the engine's newer way to say it, which refuses a path that the host does not have. */
const newEntry = (mount: ContainerMountInput): MountEntry => ({
  place: 'Mounts',
  target: mount.target,
  mount,
  setting: {
    Type: mount.type,
    Target: mount.target,
    ...(mount.source !== null && { Source: mount.source }),
    ...(mount.readOnly && { ReadOnly: true }),
  } as MountSetting,
});

/** Changes only what is asked for, because a mount has more options than are shown. */
const changedEntry = (
  entry: MountEntry,
  wanted: ContainerMountInput,
): MountEntry => {
  const { mount } = entry;
  if (mount?.type !== wanted.type) return newEntry(wanted);
  const { source, readOnly } = wanted;
  const isElsewhere = source !== mount.source;
  if (!isElsewhere && readOnly === mount.readOnly) return entry;
  if (isElsewhere && source === null) return newEntry(wanted);
  if (entry.place === 'Tmpfs')
    return { ...entry, options: withAccess(entry.options, readOnly) };
  if (entry.place === 'Mounts')
    return {
      ...entry,
      setting: {
        ...entry.setting,
        ...(source !== null && { Source: source }),
        ReadOnly: readOnly,
      },
    };
  const [from, path, options = ''] = entry.bind.split(':');
  const isPlain = optionsOf(options).every((option) => /^r[ow]$/.test(option));
  if (isElsewhere && isPlain) return newEntry(wanted);
  return {
    ...entry,
    bind: `${source ?? from}:${path}:${withAccess(options, readOnly)}`,
  };
};

const withEntries = (
  create: Create,
  entries: MountEntry[],
  removed: readonly string[],
): Create => ({
  ...create,
  // One that is left here would get an empty volume.
  Volumes: Object.fromEntries(
    Object.entries(create.Volumes ?? {}).filter(
      ([target]) => !removed.includes(cleanPath(target)),
    ),
  ),
  HostConfig: {
    ...create.HostConfig,
    Binds: entries.flatMap((one) => (one.place === 'Binds' ? one.bind : [])),
    Mounts: entries.flatMap((one) =>
      one.place === 'Mounts' ? one.setting : [],
    ),
    Tmpfs: Object.fromEntries(
      entries.flatMap((one) =>
        one.place === 'Tmpfs' ? [[one.target, one.options]] : [],
      ),
    ),
  },
});

const mountsRefusalOf = ({ VolumesFrom }: HostConfig) =>
  VolumesFrom?.length
    ? 'This container takes mounts over from another one, so they cannot be changed here.'
    : null;

const withMounts = (
  create: Create,
  mounts: ContainerMountInput[],
  image: ImageDefaults | null,
): Create => {
  const { HostConfig = {} } = create;
  const refusal = mountsRefusalOf(HostConfig);
  if (refusal !== null) refuse(refusal);
  const entries = mountEntriesOf(HostConfig);
  const wanted = new Map<string, ContainerMountInput>();
  for (const mount of mounts) {
    const target = cleanPath(mount.target);
    const isTaken = entries.some((one) => !one.mount && one.target === target);
    if (wanted.has(target) || isTaken) refuse(`Two mounts use ${target}.`);
    const source =
      mount.type === 'bind' && mount.source !== null
        ? cleanPath(mount.source)
        : mount.source;
    wanted.set(target, { ...mount, source, target });
  }
  const removed = entries.filter(
    ({ mount, target }) => mount && !wanted.has(target),
  );
  const fixed = volumeTargetsOf(image).find((path) =>
    removed.some(({ target }) => target === path),
  );
  if (fixed !== undefined)
    refuse(
      `The image wants a volume at ${fixed}, so what is mounted there can be changed but not removed.`,
    );
  const present = new Set(entries.map(({ target }) => target));
  return withEntries(
    create,
    [
      ...entries.flatMap((entry) => {
        if (!entry.mount) return entry;
        const mount = wanted.get(entry.target);
        return mount ? changedEntry(entry, mount) : [];
      }),
      ...[...wanted.values()]
        .filter(({ target }) => !present.has(target))
        .map(newEntry),
    ],
    removed.map(({ target }) => target),
  );
};

const volumeTargetsOf = (image: ImageDefaults | null) =>
  Object.keys(image?.Volumes ?? {}).map(cleanPath);

/** Gives every volume without a name a new and empty one. */
export const withoutUnnamedVolumes = (create: Create): Create =>
  withEntries(
    create,
    mountEntriesOf(create.HostConfig ?? {}).map((entry) =>
      entry.mount?.type === 'volume' && entry.mount.source === null
        ? newEntry(entry.mount)
        : entry,
    ),
    [],
  );

/** The targets of the volumes without a name. */
export const unnamedVolumesOf = ({ HostConfig = {} }: Create) =>
  mountEntriesOf(HostConfig)
    .filter(({ mount }) => mount?.type === 'volume' && mount.source === null)
    .map(({ target }) => target);

// Limits and the restart policy

const limitsOf = ({
  Memory,
  NanoCpus,
  CpuQuota = 0,
  CpuPeriod,
}: HostConfig): ContainerSettingValues['limits'] => {
  const quota =
    CpuQuota > 0
      ? Math.round(
          (CpuQuota / (CpuPeriod || defaultCpuPeriod)) * nanoCpusPerCpu,
        )
      : null;
  return { memoryBytes: Memory || null, nanoCpus: NanoCpus || quota };
};

/** The limit of memory and swap together, with as much swap as before. */
const swapLimitFor = (
  memoryBytes: number | null,
  { Memory = 0, MemorySwap = 0 }: HostConfig,
) => {
  if (MemorySwap <= 0) return MemorySwap;
  // The engine's own choice is twice the memory, and it makes it again.
  const isChosen = Memory > 0 && MemorySwap !== Memory * 2;
  return memoryBytes !== null && isChosen
    ? memoryBytes + (MemorySwap - Memory)
    : 0;
};

const withLimits = (
  create: Create,
  { memoryBytes, nanoCpus }: NonNullable<ContainerChanges['limits']>,
  cpus: number | null,
): Create => {
  const { HostConfig = {} } = create;
  const before = limitsOf(HostConfig);
  const changed = { ...HostConfig };
  if (memoryBytes !== before.memoryBytes) {
    const { MemoryReservation = 0 } = HostConfig;
    if (memoryBytes !== null && memoryBytes < MemoryReservation)
      refuse(
        `This container reserves ${Math.round(MemoryReservation / bytesPerMegabyte)} MB of memory, so its limit cannot be lower.`,
      );
    changed.Memory = memoryBytes ?? 0;
    changed.MemorySwap = swapLimitFor(memoryBytes, HostConfig);
  }
  if (nanoCpus !== before.nanoCpus) {
    if (nanoCpus !== null && cpus !== null && nanoCpus > cpus * nanoCpusPerCpu)
      refuse(`The host has only ${cpus} CPUs.`);
    changed.NanoCpus = nanoCpus ?? 0;
    // The engine takes only one way to say it.
    changed.CpuQuota = 0;
    changed.CpuPeriod = 0;
  }
  return { ...create, HostConfig: changed };
};

const withRestartPolicy = (
  create: Create,
  { name, maximumRetries }: NonNullable<ContainerChanges['restartPolicy']>,
): Create => {
  if (create.HostConfig?.AutoRemove && name !== 'no')
    refuse(
      'This container is removed when it stops, so it cannot start again by itself.',
    );
  return {
    ...create,
    HostConfig: {
      ...create.HostConfig,
      RestartPolicy: {
        Name: name,
        MaximumRetryCount: name === 'on-failure' ? maximumRetries : 0,
      },
    },
  };
};

// All together

export const hasChanges = (changes: ContainerChanges) =>
  Object.values(changes).some((change) => change !== undefined);

/**
 * Applies changes to what a container would be created with. Refuses what the
 * image or the engine would undo or not take. No message holds the value of a
 * variable.
 */
export const withChanges = (
  create: Create,
  { env, ports, mounts, limits, restartPolicy }: ContainerChanges,
  { image, cpus }: ChangeSurroundings,
): Create => {
  let changed = create;
  if (env) changed = withEnvironment(changed, env, image);
  if (ports) changed = withPorts(changed, ports);
  if (mounts) changed = withMounts(changed, mounts, image);
  if (limits) changed = withLimits(changed, limits, cpus);
  if (restartPolicy) changed = withRestartPolicy(changed, restartPolicy);
  return changed;
};

/** What changes start from, by what a container would be created with. */
export const changeableSettingsOf = (
  create: Create,
  image: ImageDefaults | null,
) => {
  const { HostConfig = {}, Env } = create;
  const ports = portEntriesOf(HostConfig);
  const mounts = mountEntriesOf(HostConfig);
  const { Name, MaximumRetryCount } = HostConfig.RestartPolicy ?? {};
  return {
    env: environmentOf(Env, image),
    ports: ports.flatMap(({ port }) => port ?? []),
    keptPorts: ports
      .filter(({ port }) => port === null)
      .map(({ key, binding }) => rangeText(key, binding)),
    publishesAllPorts: HostConfig.PublishAllPorts ?? false,
    portsRefusal: portsRefusalOf(HostConfig),
    mounts: mounts.flatMap(({ mount }) => mount ?? []),
    keptMounts: mounts
      .filter(({ mount }) => mount === null)
      .map(({ target }) => target),
    mountsRefusal: mountsRefusalOf(HostConfig),
    limits: limitsOf(HostConfig),
    restartPolicy: {
      name: (Name || 'no') as ContainerSettingValues['restartPolicy']['name'],
      maximumRetries: MaximumRetryCount ?? 0,
    },
  } satisfies Partial<ContainerSettingValues>;
};

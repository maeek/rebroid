import type { EngineDetails } from '../contracts/engine-ports';

const maxEntries = 50;
const maxTextLength = 300;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const textOf = (value: unknown) =>
  typeof value === 'string' && value ? value.slice(0, maxTextLength) : null;

const countOf = (value: unknown) =>
  typeof value === 'number' && value >= 0 ? value : null;

const textsOf = (value: unknown) =>
  Array.isArray(value)
    ? value.flatMap((entry) => textOf(entry) ?? []).slice(0, maxEntries)
    : [];

/** `name=seccomp,profile=builtin` is `seccomp`. An older engine sends the name alone. */
const securityOptionOf = (option: string) =>
  option
    .split(',')
    .find((part) => part.startsWith('name='))
    ?.slice('name='.length) ?? option;

export const engineProtectionsOf = (info: Record<string, unknown>) => ({
  securityOptions: textsOf(info.SecurityOptions),
  cgroupVersion: textOf(info.CgroupVersion),
  kernelVersion: textOf(info.KernelVersion),
});

/** An address without the name and password that it may carry. */
const withoutUserInfo = (address: string) =>
  address.replace(/^([a-z][a-z\d+.-]*:\/\/)?[^/@]*@/i, '$1');

/** The registries that are not checked. The engine always counts its own machine as one, which says nothing. */
const insecureRegistriesOf = (config: Record<string, unknown>) => {
  const ranges = textsOf(config.InsecureRegistryCIDRs).filter(
    (range) => !range.startsWith('127.') && !range.startsWith('::1'),
  );
  const named = isRecord(config.IndexConfigs)
    ? Object.values(config.IndexConfigs).flatMap((index) =>
        isRecord(index) && index.Secure === false
          ? (textOf(index.Name) ?? [])
          : [],
      )
    : [];
  return [...named, ...ranges].slice(0, maxEntries);
};

/** Reads what `docker info` answers. Podman leaves out much of it. */
export const engineDetailsOf = (
  info: Record<string, unknown>,
): EngineDetails => {
  const registries = isRecord(info.RegistryConfig) ? info.RegistryConfig : {};
  return {
    containers: {
      total: countOf(info.Containers),
      running: countOf(info.ContainersRunning),
      paused: countOf(info.ContainersPaused),
      stopped: countOf(info.ContainersStopped),
    },
    images: countOf(info.Images),
    loggingDriver: textOf(info.LoggingDriver),
    cgroupDriver: textOf(info.CgroupDriver),
    cgroupVersion: textOf(info.CgroupVersion),
    defaultRuntime: textOf(info.DefaultRuntime),
    runtimes: isRecord(info.Runtimes)
      ? textsOf(Object.keys(info.Runtimes)).sort()
      : [],
    liveRestore:
      typeof info.LiveRestoreEnabled === 'boolean'
        ? info.LiveRestoreEnabled
        : null,
    securityOptions: textsOf(info.SecurityOptions).map(securityOptionOf),
    registryMirrors: textsOf(registries.Mirrors).map(withoutUserInfo),
    insecureRegistries: insecureRegistriesOf(registries),
    // Only whether: the address of a proxy often has a password in it.
    usesProxy: [info.HttpProxy, info.HttpsProxy].some(
      (proxy) => textOf(proxy) !== null,
    ),
    warnings: textsOf(info.Warnings).map((warning) =>
      warning.replace(/^WARNING:\s*/i, ''),
    ),
  };
};

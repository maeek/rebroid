export type DockerEngineFlavor = 'docker' | 'podman' | 'unknown';

/** Network inspect fields that name the host bridge on Docker and Podman. */
export interface BridgeNetworkInspect {
  Id?: string;
  Driver?: string;
  Options?: Record<string, string> | null;
  /** Podman's libpod field, present in some compat responses. */
  network_interface?: unknown;
}

const bridgeNameOption = 'com.docker.network.bridge.name';
const interfaceName = /^[a-zA-Z0-9_.-]{1,15}$/;

const validName = (value: unknown) =>
  typeof value === 'string' && interfaceName.test(value) ? value : null;

/**
 * The host bridge interface of a bridge network, or null when the engine does
 * not report it. Docker names a user-defined bridge `br-<id[:12]>` unless the
 * network sets a name; Podman reports its interface in compat responses.
 */
export const resolveBridgeInterface = (
  inspect: BridgeNetworkInspect,
  flavor: DockerEngineFlavor,
) => {
  const option = inspect.Options?.[bridgeNameOption];
  if (option) return validName(option);
  if (inspect.network_interface) return validName(inspect.network_interface);
  if (inspect.Driver !== 'bridge' || flavor !== 'docker' || !inspect.Id) {
    return null;
  }
  return validName(`br-${inspect.Id.slice(0, 12)}`);
};

/** Identifies Podman from its compat version response. */
export const engineFlavorFromVersion = (
  version: unknown,
): DockerEngineFlavor => {
  if (!version || typeof version !== 'object') return 'unknown';
  const components = (version as { Components?: unknown }).Components;
  const names = Array.isArray(components)
    ? components.map((component: unknown) =>
        component && typeof component === 'object'
          ? String((component as { Name?: unknown }).Name ?? '')
          : '',
      )
    : [];
  if (names.some((name) => /podman/i.test(name))) return 'podman';
  return names.some((name) => /^engine$/i.test(name)) ? 'docker' : 'unknown';
};

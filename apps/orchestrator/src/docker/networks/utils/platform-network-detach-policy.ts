import { isRebroidServiceImage } from '../../egress/utils/egress-resources';

const managedLabel = 'com.rebroid.managed';
const componentLabel = 'com.rebroid.component';
const applicationIdLabel = 'com.rebroid.application-id';

/** The network a platform operator asks to detach a container from. */
export type DetachNetworkTarget = {
  name: string;
  driver: string;
  labels: Record<string, string>;
};

/** The container a platform operator asks to detach. */
export type DetachContainerTarget = {
  id: string;
  name: string;
  hostname: string | null;
  image: string;
  labels: Record<string, string>;
};

/** Rebroid's own containers, which the stack's deployment wires up. */
export type RebroidServiceContainers = {
  orchestratorHostname: string;
  displaySidecar: { id?: string; name: string };
};

const sameContainer = (container: DetachContainerTarget, reference: string) =>
  Boolean(reference) &&
  (container.id === reference ||
    container.id.startsWith(reference) ||
    container.name === reference);

const isRebroidServiceContainer = (
  container: DetachContainerTarget,
  services: RebroidServiceContainers,
) =>
  sameContainer(container, services.orchestratorHostname) ||
  container.hostname === services.orchestratorHostname ||
  sameContainer(container, services.displaySidecar.id ?? '') ||
  sameContainer(container, services.displaySidecar.name) ||
  isRebroidServiceImage(container.image);

/**
 * Why a platform operator must not detach this container from this network,
 * or null when Docker may do it. Rebroid wires its device networks, egress
 * networks and own services itself; detaching them by hand would break device
 * isolation, egress routing or the stack.
 */
export const platformNetworkDetachRefusal = (
  network: DetachNetworkTarget,
  container: DetachContainerTarget,
  services: RebroidServiceContainers,
): string | null => {
  if (network.driver === 'host' || network.driver === 'null') {
    return `Containers on the ${network.name} network use that network mode and cannot be detached. Recreate the container with another network instead.`;
  }
  const managedNetwork = network.labels[managedLabel] === 'true';
  const networkComponent = managedNetwork
    ? network.labels[componentLabel]
    : undefined;
  if (networkComponent === 'egress-network') {
    return 'This network belongs to an egress gateway, and Rebroid routes device traffic through it. Delete the egress gateway instead.';
  }
  if (managedNetwork && networkComponent !== 'network') {
    return 'Rebroid manages this network and its containers. It removes them together when they are no longer needed.';
  }
  if (container.labels[managedLabel] === 'true') {
    return container.labels[applicationIdLabel]
      ? "Rebroid manages this device's networks. Change the device's network settings, or remove the device, instead."
      : 'Rebroid manages this container and its networks, so it cannot be detached here.';
  }
  if (isRebroidServiceContainer(container, services)) {
    return "This is one of Rebroid's own service containers, and detaching it would break Rebroid. Change its networks in the deployment's Compose file instead.";
  }
  return null;
};

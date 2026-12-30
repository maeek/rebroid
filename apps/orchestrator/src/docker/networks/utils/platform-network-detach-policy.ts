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
export type DetachContainerTarget = { labels: Record<string, string> };

/**
 * Why a platform operator must not detach this container from this network,
 * or null when Docker may do it. Rebroid wires its device and egress networks
 * itself; detaching from them by hand would break device isolation or egress
 * routing. Its own services are refused by `containerChangeRefusal`.
 */
export const platformNetworkDetachRefusal = (
  network: DetachNetworkTarget,
  container: DetachContainerTarget,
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
  return null;
};

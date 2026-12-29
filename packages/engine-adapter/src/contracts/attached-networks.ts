interface NetworkIdentity {
  id: string;
  name: string;
}

/** What an inspect of a container says about its networks, by their names. */
interface InspectedNetworks {
  NetworkSettings?: {
    Networks?: Record<string, { NetworkID?: string } | null> | null;
  } | null;
}

/**
 * Whether an inspect of a container names a network, also while the container
 * is stopped and the network does not list it. Docker gives the id of the
 * network, and Podman its name. An id that is neither is that of a removed
 * network of the same name.
 */
export const namesNetwork = (
  { NetworkSettings }: InspectedNetworks,
  { id, name }: NetworkIdentity,
) =>
  Object.entries(NetworkSettings?.Networks ?? {}).some(
    ([key, endpoint]) =>
      endpoint?.NetworkID === id ||
      (key === name && (!endpoint?.NetworkID || endpoint.NetworkID === name)),
  );

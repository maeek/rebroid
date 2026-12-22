import { isIPv6 } from "node:net";

/** What one visitor holds for sure: an IPv4 address, or the /64 network of an IPv6 address. */
export const networkOf = (address: string): string => {
  if (!isIPv6(address)) return address;
  const [head, tail] = address.split("::");
  const before = head ? head.split(":") : [];
  const after = tail ? tail.split(":") : [];
  const skipped = Array<string>(
    Math.max(0, 8 - before.length - after.length),
  ).fill("0");
  return [...before, ...skipped, ...after].slice(0, 4).join(":");
};

/**
 * The connection to close when there are too many: the oldest of the network
 * that has the most, so a flood closes its own and not those of agents.
 */
export const oldestOfLargestNetwork = <Connection>(
  connections: Iterable<Connection>,
  addressOf: (connection: Connection) => string,
): Connection | undefined => {
  const byNetwork = new Map<string, Connection[]>();
  let largest: Connection[] = [];
  for (const connection of connections) {
    const network = networkOf(addressOf(connection));
    const group = byNetwork.get(network) ?? [];
    byNetwork.set(network, group);
    group.push(connection);
    if (group.length > largest.length) largest = group;
  }
  return largest[0];
};

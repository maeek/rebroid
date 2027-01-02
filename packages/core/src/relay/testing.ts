import type { NetworkInterfaceInfo } from "node:os";

/** For tests: the interfaces of a host, from the addresses with their prefix. */
export const interfacesOf = (
  named: Record<string, string[]>,
): NodeJS.Dict<NetworkInterfaceInfo[]> =>
  Object.fromEntries(
    Object.entries(named).map(([name, cidrs]) => [
      name,
      cidrs.map(
        (cidr) =>
          ({ address: cidr.split("/")[0], cidr }) as NetworkInterfaceInfo,
      ),
    ]),
  );

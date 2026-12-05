import { BlockList } from "node:net";
import type { networkInterfaces } from "node:os";

export function isProtectedBrokerAddress(
  host: string,
  interfaces: ReturnType<typeof networkInterfaces>,
  deviceInterface?: string,
) {
  const protectedAddresses = new BlockList();
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const address of addresses ?? []) {
      if (address.family !== "IPv4" || !address.cidr) continue;
      const prefix = Number(address.cidr.split("/")[1]);
      if (name !== deviceInterface || address.internal) {
        protectedAddresses.addSubnet(address.address, prefix, "ipv4");
      } else {
        protectedAddresses.addAddress(address.address, "ipv4");
        // Even a device-facing LAN can have a network and a broadcast address.
        if (prefix <= 30) {
          const octets = address.address.split(".").map(Number);
          const mask = address.netmask.split(".").map(Number);
          protectedAddresses.addAddress(
            octets.map((n, i) => n & mask[i]).join("."),
          );
          protectedAddresses.addAddress(
            octets.map((n, i) => n | (255 - mask[i])).join("."),
          );
        }
      }
    }
  }
  return protectedAddresses.check(host, "ipv4");
}

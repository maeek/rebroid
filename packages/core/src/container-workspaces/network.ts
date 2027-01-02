import { isPrivateNetworkCidr, normalizeIpv4Cidr } from "../firewall/policy";

/** The length of the network of every workspace. */
const workspaceBlockBits = 28;
const blockSize = 2 ** (32 - workspaceBlockBits);

const toNumber = (address: string) =>
  address
    .split(".")
    .reduce((value, octet) => value * 256 + Number.parseInt(octet, 10), 0);

const toAddress = (value: number) =>
  [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join(".");

/** The first address of an IPv4 range, and the one after its last, as numbers. */
const bounds = (range: string) => {
  const [address = "", bits] = range.split("/");
  const start = toNumber(address);
  return { start, end: start + 2 ** (32 - Number(bits)) };
};

/** The network of one workspace: the bridge has the first address, the container the second. */
export const workspaceNetworkOf = (subnet: string) => {
  const { start } = bounds(subnet);
  return {
    subnet,
    gateway: toAddress(start + 1),
    address: toAddress(start + 2),
  };
};

/** Every block of the ranges that the network of a workspace can have, in order. */
export function* workspaceSubnetsOf(ranges: readonly string[]) {
  for (const range of ranges) {
    const { start, end } = bounds(range);
    for (let block = start; block < end; block += blockSize)
      yield `${toAddress(block)}/${workspaceBlockBits}`;
  }
}

/** Whether the ranges hold the subnet. */
export const isWithinRanges = (ranges: readonly string[], subnet: string) => {
  const { start } = bounds(subnet);
  return ranges.some((range) => {
    const within = bounds(range);
    return start >= within.start && start < within.end;
  });
};

/** Whether the text is a network that a workspace may have: a whole block of a private range. */
export const isWorkspaceSubnet = (subnet: string): boolean =>
  subnet.endsWith(`/${workspaceBlockBits}`) &&
  normalizeIpv4Cidr(subnet) === subnet &&
  bounds(subnet).start % blockSize === 0 &&
  isPrivateNetworkCidr(subnet);

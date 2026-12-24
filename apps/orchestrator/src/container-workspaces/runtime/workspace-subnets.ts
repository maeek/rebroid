const blockBits = 28;
const blockSize = 2 ** (32 - blockBits);

const toNumber = (address: string) =>
  address
    .split('.')
    .reduce((value, octet) => value * 256 + Number.parseInt(octet, 10), 0);

const toAddress = (value: number) =>
  [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join('.');

const bounds = (range: string) => {
  const [address, bits] = range.split('/');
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

/** The first /28 of the ranges that nobody has, or null when none is left. */
export const findFreeSubnet = (
  ranges: readonly string[],
  isTaken: (subnet: string) => boolean,
): string | null => {
  for (const range of ranges) {
    const { start, end } = bounds(range);
    for (let block = start; block < end; block += blockSize) {
      const subnet = `${toAddress(block)}/${blockBits}`;
      if (!isTaken(subnet)) return subnet;
    }
  }
  return null;
};

/** Whether the stream relay still reaches the subnet, whose ranges an operator can change. */
export const isWithinRanges = (ranges: readonly string[], subnet: string) => {
  const { start } = bounds(subnet);
  return ranges.some((range) => {
    const within = bounds(range);
    return start >= within.start && start < within.end;
  });
};

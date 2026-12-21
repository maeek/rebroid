/** A parsed IP address: its family, width in bits and numeric value. */
export interface IpAddress {
  family: 'ipv4' | 'ipv6';
  bits: 32 | 128;
  value: bigint;
}

const parseIpv4Value = (text: string): bigint | null => {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256n + BigInt(octet);
  }
  return value;
};

const parseIpv6Value = (text: string): bigint | null => {
  if (!/^[0-9a-fA-F:.]{2,45}$/.test(text)) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const groupsOf = (part: string): string[] | null => {
    if (part === '') return [];
    const groups = part.split(':');
    const last = groups.at(-1) ?? '';
    if (last.includes('.')) {
      const ipv4 = parseIpv4Value(last);
      if (ipv4 === null) return null;
      groups.splice(
        -1,
        1,
        ((ipv4 >> 16n) & 0xffffn).toString(16),
        (ipv4 & 0xffffn).toString(16),
      );
    }
    return groups.every((group) => /^[0-9a-fA-F]{1,4}$/.test(group))
      ? groups
      : null;
  };
  const head = groupsOf(halves[0] ?? '');
  const tail = halves.length === 2 ? groupsOf(halves[1] ?? '') : [];
  if (!head || !tail) return null;
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(missing).fill('0'), ...tail];
  return groups.reduce(
    (value, group) => (value << 16n) + BigInt(Number.parseInt(group, 16)),
    0n,
  );
};

/** Parses a dotted IPv4 or a colon-separated IPv6 address; null when the text is neither. */
export const parseIp = (text: string): IpAddress | null => {
  if (text.includes(':')) {
    const value = parseIpv6Value(text);
    return value === null ? null : { family: 'ipv6', bits: 128, value };
  }
  const value = parseIpv4Value(text);
  return value === null ? null : { family: 'ipv4', bits: 32, value };
};

/** The first and last address of the subnet `address/prefix`. */
export const subnetOf = (
  address: IpAddress,
  prefix: number,
): { first: bigint; last: bigint } => {
  const hostBits = BigInt(address.bits - prefix);
  const size = 1n << hostBits;
  const first = (address.value >> hostBits) << hostBits;
  return { first, last: first + size - 1n };
};

/** Whether `candidate` is a usable host address of the subnet (IPv4 leaves out its network and broadcast address). */
export const isHostOf = (
  candidate: IpAddress,
  subnet: { first: bigint; last: bigint },
): boolean => {
  if (candidate.family === 'ipv4') {
    return candidate.value > subnet.first && candidate.value < subnet.last;
  }
  return candidate.value >= subnet.first && candidate.value <= subnet.last;
};

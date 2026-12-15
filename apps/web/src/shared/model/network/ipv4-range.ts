export type Ipv4RangeSize = { kind: 'single' } | { kind: 'all' } | { kind: 'count'; count: number }

/** How many addresses an IPv4 CIDR covers: one, every address, or a count. */
export const ipv4RangeSize = (cidr: string): Ipv4RangeSize | undefined => {
  const prefix = Number(cidr.split('/')[1] ?? 32)
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return undefined
  if (prefix === 32) return { kind: 'single' }
  if (prefix === 0) return { kind: 'all' }
  return { kind: 'count', count: 2 ** (32 - prefix) }
}

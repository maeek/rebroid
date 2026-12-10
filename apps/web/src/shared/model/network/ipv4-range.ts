const addressCount = new Intl.NumberFormat('en-US')

/** How many addresses an IPv4 CIDR covers, in words: "Single address", "256 addresses". */
export const ipv4RangeSizeLabel = (cidr: string) => {
  const prefix = Number(cidr.split('/')[1] ?? 32)
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return undefined
  if (prefix === 32) return 'Single address'
  if (prefix === 0) return 'All IPv4 addresses'
  return `${addressCount.format(2 ** (32 - prefix))} addresses`
}

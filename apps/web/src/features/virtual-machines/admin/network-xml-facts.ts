/** Facts of a libvirt network definition that the network list does not carry. */
export type NetworkXmlFacts = {
  bridgeStp: boolean | null
  bridgeDelaySeconds: number | null
  mac: string | null
  natPorts: { start: number; end: number } | null
  dns: boolean | null
}

const elementAttributes = (xml: string, name: string): Record<string, string> | null => {
  const match = new RegExp(`<${name}(\\s[^>]*)?/?>`).exec(xml)
  if (!match) return null
  const attributes: Record<string, string> = {}
  for (const [, key, double, single] of (match[1] ?? '').matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attributes[key] = double ?? single ?? ''
  }
  return attributes
}

const onOff = (value: string | undefined) => {
  if (value === 'on' || value === 'yes') return true
  if (value === 'off' || value === 'no') return false
  return null
}

const integer = (value: string | undefined) => {
  if (value === undefined || !/^\d+$/.test(value)) return null
  return Number(value)
}

/** Reads the bridge, MAC, NAT port range and DNS switch from a network's XML. Missing parts read as null. */
export const networkXmlFacts = (xml: string): NetworkXmlFacts => {
  const bridge = elementAttributes(xml, 'bridge')
  const mac = elementAttributes(xml, 'mac')
  const port = elementAttributes(xml, 'port')
  const dns = elementAttributes(xml, 'dns')
  const start = integer(port?.start)
  const end = integer(port?.end)
  return {
    bridgeStp: onOff(bridge?.stp),
    bridgeDelaySeconds: integer(bridge?.delay),
    mac: mac?.address ?? null,
    natPorts: start !== null && end !== null ? { start, end } : null,
    dns: dns ? (onOff(dns.enable) ?? true) : null
  }
}

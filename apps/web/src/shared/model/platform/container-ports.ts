import type { PlatformContainer } from '@/shared/contracts/platform'

type Port = PlatformContainer['ports'][number]

export type PublishedPort = {
  key: string
  label: string
  port: number
  loopback: boolean
  tcp: boolean
  secure: boolean
}

const loopback = (ip: string | null | undefined) => ip === '::1' || Boolean(ip?.startsWith('127.'))

/** The ports a container publishes on its host, once each: Docker lists IPv4 and IPv6 apart. */
export const publishedPorts = (ports: readonly Port[]): PublishedPort[] => {
  const found = new Map<string, PublishedPort>()
  for (const { ip, privatePort, publicPort, type } of ports) {
    if (!publicPort) continue
    const key = `${publicPort}/${type}`
    const known = found.get(key)
    found.set(key, {
      key,
      label: `${publicPort}:${privatePort}${type === 'tcp' ? '' : `/${type}`}`,
      port: publicPort,
      loopback: loopback(ip) && (known?.loopback ?? true),
      tcp: type === 'tcp',
      secure: privatePort === 443 || privatePort === 8443
    })
  }
  return [...found.values()].toSorted((left, right) => left.port - right.port)
}

/** The address of a published port as seen from this browser, which reached Rebroid at `hostname`. */
export const publishedPortHref = ({ port, secure }: PublishedPort, hostname: string) =>
  `${secure ? 'https' : 'http'}://${hostname}:${port}`

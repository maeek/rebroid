const asWritten: Readonly<Record<string, string>> = {
  ai: 'AI',
  apk: 'APK',
  apks: 'APKs',
  cpu: 'CPU',
  cpus: 'CPUs',
  cidr: 'CIDR',
  cidrs: 'CIDRs',
  id: 'ID',
  ids: 'IDs',
  ip: 'IP',
  ipv4: 'IPv4',
  ipv6: 'IPv6',
  mac: 'MAC',
  mb: 'MB',
  mib: 'MiB',
  gb: 'GB',
  gib: 'GiB',
  mfa: 'MFA',
  os: 'OS',
  sdk: 'SDK',
  sha256: 'SHA-256',
  ssh: 'SSH',
  tpm: 'TPM',
  url: 'URL',
  uuid: 'UUID',
  vcpus: 'vCPUs',
  vnc: 'VNC',
  xml: 'XML'
}

/** A name of the API as people write it: `displayName` becomes "Display name", and `status.lastRunAt` "Status: last run at". */
export const labelOf = (key: string) => {
  const text = key
    .split('.')
    .map(part =>
      part
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[_-]/g, ' ')
        .split(' ')
        .map(word => asWritten[word.toLowerCase()] ?? word.toLowerCase())
        .join(' ')
    )
    .join(': ')
  return /^(?:vCPU|IPv)/.test(text) ? text : text.charAt(0).toUpperCase() + text.slice(1)
}

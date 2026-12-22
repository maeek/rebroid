const loopbackHost = /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/i

/** The address a host's agent gets when the admin enters none: this page's host name, unless it is loopback. */
export const defaultAgentAddress = () => {
  if (typeof window === 'undefined') return ''
  const { hostname } = window.location
  return loopbackHost.test(hostname) ? '' : hostname
}

/** A host name, IPv4 or bracketed IPv6 address with an optional port, as the orchestrator accepts it. */
export const isAgentAddress = (value: string) =>
  value.length > 0 && value.length <= 255 && !/[\s/?#@]/.test(value) && URL.canParse(`tcp://${value}`)

const loopbackHost = /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/i

/** The address a host's agent gets when the admin enters none: this page's origin, unless it is loopback. */
export const defaultAgentAddress = () => {
  if (typeof window === 'undefined') return ''
  const { hostname, origin } = window.location
  return loopbackHost.test(hostname) ? '' : origin
}

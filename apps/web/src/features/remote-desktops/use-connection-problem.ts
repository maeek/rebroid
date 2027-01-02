import { localHostId } from '@rebroid/core/contracts/host-values'
import { useTranslations } from 'next-intl'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

type ConnectsFrom = RemoteDesktop['connectsFrom']

/** Why nothing can connect from there now, or null when it can. */
const problemOf = ({ hostId, name, state }: ConnectsFrom) => {
  if (state === 'ready') return null
  if (state === 'not-allowed') return 'notAllowed'
  // Rebroid's own server has no agent: what it can be without is the stream relay.
  if (hostId === localHostId) return 'relayMissing'
  return name === null ? 'agentRemoved' : state
}

/** Returns why a remote desktop cannot connect, as one sentence. */
export const useConnectionProblem = () => {
  const t = useTranslations('remoteDesktops.connectsFrom')
  const tHosts = useTranslations('platform.hosts')
  return (connectsFrom: ConnectsFrom) => {
    const problem = problemOf(connectsFrom)
    return problem && t(`problem.${problem}`, { agent: connectsFrom.name ?? tHosts('local') })
  }
}

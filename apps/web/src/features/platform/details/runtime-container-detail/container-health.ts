import type { ContainerInspectHealth } from '@/shared/model/platform/docker-inspect'
import type { FindingTone } from '@/shared/ui/findings'

type HealthVerdict = 'idle' | 'unchecked' | 'starting' | 'healthy' | 'failing' | 'unhealthy'

const verdictTones: Record<HealthVerdict, FindingTone> = {
  idle: 'info',
  unchecked: 'info',
  starting: 'info',
  healthy: 'success',
  failing: 'warning',
  unhealthy: 'danger'
}

const verdictOf = ({ status, failingStreak }: ContainerInspectHealth, running: boolean): HealthVerdict => {
  // Docker keeps the last answer of a container that no longer runs.
  if (!running) return 'idle'
  if (status === 'unhealthy') return 'unhealthy'
  if (status === 'healthy') return failingStreak > 0 ? 'failing' : 'healthy'
  return status === 'starting' ? 'starting' : 'unchecked'
}

/** What the health check says about the container, and the check whose output explains it. */
export const readHealthVerdict = (health: ContainerInspectHealth, running: boolean) => {
  const verdict = verdictOf(health, running)
  return {
    verdict,
    tone: verdictTones[verdict],
    /** The newest failed check, or -1. */
    latestFailure: health.runs.findIndex(run => run.exitCode !== 0)
  }
}

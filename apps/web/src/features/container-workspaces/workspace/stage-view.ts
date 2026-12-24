import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'
import type { SignalMood } from '@/shared/ui/screen-stage/signal-mood'

const limitCodes = new Set(['workspace_count_reached', 'workspace_limit_reached', 'open_machine_quota_exceeded'])

/** Why a workspace is not running: the problem the orchestrator reports, or the refusal of the last start. */
const stoppedView = (code: string | null) => {
  if (code === 'workspace_needs_firewall') return 'firewallNeeded'
  if (code === 'workspace_not_running') return 'stoppedByItself'
  return limitCodes.has(code ?? '') ? 'limitReached' : 'failed'
}

/** What stands where the screen goes. `screen` is the screen itself. */
export const stageView = (
  { state, pull }: Pick<ContainerWorkspace, 'state' | 'pull'>,
  {
    trouble,
    firewallMissing,
    mayOpen,
    onScreen
  }: {
    /** What kept a stopped workspace from running, with the code it is known by. */
    trouble: { code: string | null } | null
    /** Known before a start is refused for it. */
    firewallMissing: boolean
    mayOpen: boolean
    /** It ran when the engine last answered, so its screen may be open. */
    onScreen: boolean
  }
) => {
  switch (state) {
    case 'running':
      return mayOpen ? 'screen' : 'noAccess'
    case 'starting':
      return pull ? 'downloading' : 'starting'
    case 'stopped':
      if (trouble) return stoppedView(trouble.code)
      return firewallMissing ? 'firewallNeeded' : 'stopped'
    case 'stopping':
    case 'removing':
      return state
    default:
      // A silent engine does not end a stream.
      return state === 'unknown' && onScreen && mayOpen ? 'screen' : 'unknown'
  }
}
export type StageView = ReturnType<typeof stageView>

export const stageMoods: Record<Exclude<StageView, 'screen'>, SignalMood> = {
  noAccess: 'adrift',
  starting: 'tuning',
  downloading: 'tuning',
  stopping: 'adrift',
  removing: 'adrift',
  unknown: 'adrift',
  stopped: 'asleep',
  firewallNeeded: 'lost',
  stoppedByItself: 'lost',
  limitReached: 'lost',
  failed: 'lost'
}

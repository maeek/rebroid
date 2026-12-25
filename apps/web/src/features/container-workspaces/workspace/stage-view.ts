import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'
import type { SignalMood } from '@/shared/ui/screen-stage/signal-mood'

const limitCodes = new Set(['workspace_count_reached', 'workspace_limit_reached', 'open_machine_quota_exceeded'])

/** Why a workspace is not running: the problem the orchestrator reports, or the refusal of the last start. */
const stoppedView = (code: string | null) => {
  if (code === 'workspace_needs_firewall') return 'firewallNeeded'
  if (code === 'workspace_template_unavailable') return 'withdrawn'
  if (code === 'workspace_not_running') return 'stoppedByItself'
  return limitCodes.has(code ?? '') ? 'limitReached' : 'failed'
}

/** What stands where the screen goes. `screen` is the screen itself. */
export const stageView = (
  { state, pull, template }: Pick<ContainerWorkspace, 'state' | 'pull' | 'template'>,
  {
    trouble,
    withdrawn,
    unreadable,
    firewallMissing,
    mayOpen,
    onScreen
  }: {
    /** What kept a stopped workspace from running, with the code it is known by. */
    trouble: { code: string | null } | null
    /** The account may not start from its template any more. Known before a start is refused for it, as is the next. */
    withdrawn: boolean
    /** Nobody can start from its template until it is saved again, which only administrators are told. */
    unreadable: boolean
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
      // Whatever ended it, this is why it cannot run again.
      if (!template) return 'templateDeleted'
      if (withdrawn) return 'withdrawn'
      if (unreadable) return 'templateUnreadable'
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
  templateDeleted: 'asleep',
  withdrawn: 'asleep',
  templateUnreadable: 'asleep',
  firewallNeeded: 'lost',
  stoppedByItself: 'lost',
  limitReached: 'lost',
  failed: 'lost'
}

import { pagePath } from '@/shared/navigation/path'
import type { MachineStateTone } from './machine-state-tone'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

/** Every read of container workspaces is under this key. */
const containerWorkspacesQueryKey = ['container-workspaces'] as const
export const containerWorkspaceListQueryKey = [...containerWorkspacesQueryKey, 'list'] as const
export const containerWorkspaceQueryKey = (id: string) => [...containerWorkspacesQueryKey, 'one', id] as const

export const workspaceTemplatesQueryKey = [...containerWorkspacesQueryKey, 'templates'] as const

export const containerWorkspacesBffPath = '/api/bff/container-workspaces'

export const containerWorkspaceHref = (id: string) => pagePath('/machines/containers/[id]', { id })

const conditionTones = {
  running: 'success',
  stoppingSoon: 'warning',
  starting: 'info',
  downloading: 'info',
  stopping: 'info',
  removing: 'info',
  stopped: 'neutral',
  failed: 'danger',
  unknown: 'muted'
} as const satisfies Record<string, MachineStateTone>

/** What the console says a workspace is doing: `containerWorkspaces.state.*` names each. */
type ContainerWorkspaceCondition = keyof typeof conditionTones

type Observed = Pick<ContainerWorkspace, 'state' | 'pull' | 'problem' | 'stopsAt'>

export const containerWorkspaceCondition = ({
  state,
  pull,
  problem,
  stopsAt
}: Observed): ContainerWorkspaceCondition => {
  switch (state) {
    case 'running':
      return stopsAt ? 'stoppingSoon' : 'running'
    case 'starting':
      return pull ? 'downloading' : 'starting'
    case 'stopped':
      return problem ? 'failed' : 'stopped'
    case 'stopping':
    case 'removing':
      return state
    default:
      // The engine does not answer, or a newer orchestrator names a state this console does not know.
      return 'unknown'
  }
}

export const containerWorkspaceTone = (condition: ContainerWorkspaceCondition): MachineStateTone =>
  conditionTones[condition]

/** The change that switches a workspace on or off now, if one can. A stop also ends a start. */
export const containerWorkspaceSwitch = ({ state }: Pick<ContainerWorkspace, 'state'>): 'start' | 'stop' | null => {
  if (state === 'stopped') return 'start'
  return state === 'running' || state === 'starting' ? 'stop' : null
}

import { pagePath } from '@/shared/navigation/path'
import type { MachineStateTone } from './machine-state-tone'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

/** Every read of container workspaces is under this key. */
const containerWorkspacesQueryKey = ['container-workspaces'] as const
export const containerWorkspaceListQueryKey = [...containerWorkspacesQueryKey, 'list'] as const
export const containerWorkspaceQueryKey = (id: string) => [...containerWorkspacesQueryKey, 'one', id] as const

export const workspaceTemplatesQueryKey = [...containerWorkspacesQueryKey, 'templates'] as const

export const containerWorkspacesBffPath = '/api/bff/container-workspaces'

/** The sections of a container's page, in tab order. */
export const containerWorkspaceViews = ['overview', 'workflows', 'files'] as const
export type ContainerWorkspaceView = (typeof containerWorkspaceViews)[number]

/** The page of each section of a container. */
export const containerWorkspacePage = (view: ContainerWorkspaceView) =>
  view === 'overview' ? '/machines/containers/[id]' : (`/machines/containers/[id]/${view}` as const)

export const containerWorkspaceHref = (id: string, view: ContainerWorkspaceView = 'overview') =>
  pagePath(containerWorkspacePage(view), { id })

/** The page that shows only its screen, and connects as it opens. */
export const containerWorkspaceViewerHref = (id: string) => pagePath('/viewer/containers/[id]', { id })

const recentIdPrefix = 'container:'

/** The id a container workspace has among the recently opened machines. */
export const containerWorkspaceRecentId = (id: string) => `${recentIdPrefix}${id}`

/** Reads such an id back, or null when it is not a container workspace's. */
export const parseContainerWorkspaceRecentId = (id: string) =>
  id.startsWith(recentIdPrefix) && id.length > recentIdPrefix.length ? id.slice(recentIdPrefix.length) : null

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
export type ContainerWorkspaceCondition = keyof typeof conditionTones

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

/** How the monitor on its tile is drawn. */
export const containerWorkspaceFrameState = (condition: ContainerWorkspaceCondition): 'live' | 'idle' | 'off' => {
  if (condition === 'running' || condition === 'stoppingSoon') return 'live'
  return condition === 'stopped' || condition === 'failed' ? 'off' : 'idle'
}

/** Whether the files of the present run, or of the next one while it is stopped, outlive a stop. */
export const containerWorkspaceKeepsFiles = ({
  keepsHome,
  cleanRun
}: Pick<ContainerWorkspace, 'cleanRun' | 'keepsHome'>) => keepsHome && !cleanRun

/** The change that switches a workspace on or off now, if one can. A stop also ends a start. */
export const containerWorkspaceSwitch = ({ state }: Pick<ContainerWorkspace, 'state'>): 'start' | 'stop' | null => {
  if (state === 'stopped') return 'start'
  return state === 'running' || state === 'starting' ? 'stop' : null
}

import type { ContainerWorkspaceEvent } from './container-workspaces'
import type { VirtualMachineStreamEvent } from './virtual-machines'

/** What the web service grants one tab: the account, whose objects it sees, and the features it may hear of. */
export type { CreateLiveEventsToken as LiveEventsGrant } from '@rebroid/core/contracts/live-events'

/** A change a domain sends with its content, as virtual machines and container workspaces do. */
export type LiveEvent = VirtualMachineStreamEvent | ContainerWorkspaceEvent

/**
 * What a page can follow, as the orchestrator's `ChangeTopic` names it, `run:<id>` being one workflow run. The last
 * two are not among those: the tab derives them from the events of their domain.
 */
export type LiveTopic =
  | 'alerts'
  | 'devices'
  | 'features'
  | 'jobs'
  | 'restore'
  | 'runs'
  | `run:${string}`
  | 'virtual-machines'
  | 'container-workspaces'

/**
 * What the BFF hands the browser for the live stream: an absolute `wss://` URL that opens it, and the token in that
 * URL, which renews an open one instead. Either use spends the token.
 */
export type LiveEventStream = { streamUrl: string; token: string }

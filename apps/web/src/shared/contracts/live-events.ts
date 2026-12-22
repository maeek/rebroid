import type { VirtualMachineStreamEvent } from './virtual-machines'
import type { OrchestratorApiSchemas } from '@rebroid/orchestrator-contracts'

/** What the web service grants one tab: the account, whose objects it sees, and the features it may hear of. */
export type LiveEventsGrant = OrchestratorApiSchemas['CreateBrowserEventsTokenDto']
export type LiveEventsToken = OrchestratorApiSchemas['BrowserEventsTokenDto']

/** A change a domain sends with its content. Virtual machines are the only domain that does. */
export type LiveEvent = VirtualMachineStreamEvent

/** What a page can follow. The orchestrator names the topics, except the last: the tab derives it from their events. */
export type LiveTopic = NonNullable<OrchestratorApiSchemas['BrowserEventFrameDto']['topic']> | 'virtual-machines'

/**
 * What the BFF hands the browser for the live stream: an absolute `wss://` URL that opens it, and the token in that
 * URL, which renews an open one instead. Either use spends the token.
 */
export type LiveEventStream = { streamUrl: string; token: string }

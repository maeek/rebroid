/** What the orchestrator reports of the SSH channel Rebroid keeps for one host's consoles. */
export type HostConsoleState = {
  /** `n/a` for the local host; null when the orchestrator reported none. */
  session: 'open' | 'idle' | 'n/a' | null
  /** The last console channel the host refused, when there is one. */
  failure: { reason: 'console_forwarding_refused'; at: string } | null
}

/** Console states by host id. */
export type HostConsoleStates = Record<string, HostConsoleState>

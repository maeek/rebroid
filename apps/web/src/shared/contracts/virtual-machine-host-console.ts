/** What the orchestrator reports of the SSH channel Rebroid keeps for one SSH host's consoles. */
export type HostConsoleState = {
  /** Null when the orchestrator reported none, as for every host without SSH. */
  session: 'open' | 'idle' | null
  /** The last console channel the host refused, when there is one. */
  failure: { reason: 'console_forwarding_refused'; at: string } | null
}

/** Console states by host id. */
export type HostConsoleStates = Record<string, HostConsoleState>

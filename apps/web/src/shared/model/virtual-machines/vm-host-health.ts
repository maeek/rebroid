import type { ServiceHealth } from '@/shared/contracts/diagnostics'

export type VmHostHealth = {
  hostId: string
  name: string
  kind: 'local' | 'remote'
  health: ServiceHealth
  /** The console transport as the orchestrator reports it; null when the entry carries none. */
  sshSession: 'open' | 'idle' | 'n/a' | null
  /** The last console channel the host refused. */
  consoleFailure: { reason: 'console_forwarding_refused'; at: string } | null
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isServiceHealth = (value: unknown): value is ServiceHealth =>
  isRecord(value) && typeof value.status === 'string' && typeof value.message === 'string'

const sshSessionOf = (details: Record<string, unknown>): VmHostHealth['sshSession'] => {
  const session = isRecord(details.console) ? details.console.sshSession : undefined
  return session === 'open' || session === 'idle' || session === 'n/a' ? session : null
}

const consoleFailureOf = (details: Record<string, unknown>): VmHostHealth['consoleFailure'] => {
  const failure = isRecord(details.console) ? details.console.lastFailure : undefined
  if (!isRecord(failure) || failure.reason !== 'console_forwarding_refused') return null
  return { reason: failure.reason, at: typeof failure.at === 'string' ? failure.at : '' }
}

/** The libvirt contribution's entries, one per host; they are details of the diagnostics, so each is read defensively. */
export const vmHostHealth = (contribution: unknown): VmHostHealth[] => {
  if (!isRecord(contribution) || isServiceHealth(contribution)) return []
  return Object.entries(contribution).flatMap(([hostId, entry]) => {
    if (!isServiceHealth(entry)) return []
    const details = isRecord(entry.details) ? entry.details : {}
    return [
      {
        hostId,
        name: typeof details.name === 'string' && details.name ? details.name : hostId,
        kind: details.kind === 'local' ? 'local' : 'remote',
        health: entry,
        sshSession: sshSessionOf(details),
        consoleFailure: consoleFailureOf(details)
      }
    ]
  })
}

/** When the contribution could not be read, the orchestrator reports one entry for the whole backend instead. */
export const vmHostsUnavailable = (contribution: unknown): ServiceHealth | null =>
  isServiceHealth(contribution) ? contribution : null

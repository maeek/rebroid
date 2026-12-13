import type { ConsoleRestoreStatus, RestoreBlocker } from '@/shared/contracts/backups'

/**
 * Where a scheduled restore is, as the console that started it sees it:
 * - `quiescing`: Rebroid stops devices and waits for running work while the console still answers;
 * - `restarting`: Rebroid restarts and applies the restore; the console may not answer;
 * - `back`: the console answers again after the restart, so the user signs in;
 * - `blocked`: Rebroid abandoned the restore before restarting.
 */
export type RestoreProgress =
  { phase: 'quiescing' | 'restarting' | 'back' } | { phase: 'blocked'; blockedBy: RestoreBlocker }

/** What one poll saw. A signed-out answer means the console is up but the session is gone. */
export type RestoreObservation =
  { kind: 'status'; status: ConsoleRestoreStatus } | { kind: 'signed-out' } | { kind: 'unreachable' }

export const nextRestoreProgress = (current: RestoreProgress, seen: RestoreObservation): RestoreProgress => {
  if (current.phase === 'back' || current.phase === 'blocked') return current
  if (seen.kind === 'unreachable') return { phase: 'restarting' }
  if (seen.kind === 'signed-out') return { phase: current.phase === 'quiescing' ? 'restarting' : 'back' }
  const { state, blockedBy } = seen.status
  if (state === 'idle' && blockedBy && current.phase === 'quiescing') return { phase: 'blocked', blockedBy }
  // The orchestrator forgets its restore state when it restarts, so idle means the restart already happened.
  if (state === 'idle' || state === 'preflight') return { phase: 'back' }
  if (state === 'restarting') return { phase: 'restarting' }
  return current
}

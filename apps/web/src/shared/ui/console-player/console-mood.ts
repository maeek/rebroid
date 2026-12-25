import type { ConsoleBlockKind, ConsoleClosure } from './console-session'
import type { ConsolePhase } from './use-console-connection'
import type { SignalMood } from '@/shared/ui/screen-stage/signal-mood'

const blockMoods: Record<ConsoleBlockKind, SignalMood> = {
  stopped: 'asleep',
  'setup-required': 'adrift',
  'restart-required': 'adrift',
  'session-limit': 'adrift',
  unreachable: 'lost',
  'forwarding-refused': 'lost'
}

/** The endings that are nobody's failure. Every other one lost the picture. */
const quietClosures: Partial<Record<ConsoleClosure, SignalMood>> = {
  machine_stopped: 'asleep',
  idle: 'adrift',
  expired: 'adrift',
  workflow: 'adrift',
  identity_changed: 'adrift',
  sign_in_refused: 'adrift',
  sign_in_not_allowed: 'adrift',
  guest_ended: 'adrift'
}

/** What the console's screen shows of its connection. A connection without a first picture still waits for one. */
export const consoleMood = ({
  block,
  prompted = false,
  phase,
  starting,
  painted
}: {
  block: ConsoleBlockKind | null
  /** The console waits for a person's answer before it connects. */
  prompted?: boolean
  phase: ConsolePhase
  /** The machine was told to start and does not read as running yet. */
  starting: boolean
  painted: boolean
}): SignalMood => {
  if (block) return block === 'stopped' && starting ? 'tuning' : blockMoods[block]
  if (prompted) return 'adrift'
  if (phase.kind === 'failed') return 'lost'
  if (phase.kind === 'closed') return quietClosures[phase.closure] ?? 'lost'
  if (phase.kind === 'disconnected') return 'adrift'
  return phase.kind === 'connected' && painted ? 'live' : 'tuning'
}

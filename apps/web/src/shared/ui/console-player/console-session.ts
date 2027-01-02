import { ActionResultError } from '@/shared/actions/action-result'
import type { ConsoleProtocol } from '@rebroid/core/virtual-machines/console'

/** What the player can show. A virtual machine's own session never speaks SSH, so the contract does not name it. */
export type ConsoleScreenProtocol = ConsoleProtocol | 'ssh'

/** What a console session allows and how its machine behaves; the player fetches nothing else about the machine. */
export type ConsoleSession = {
  /** What the socket speaks, which picks the screen. VNC when it is left out. */
  protocol?: ConsoleScreenProtocol
  /** The absolute `wss://` URL. A session opens once, so the player mints again on every connect. */
  url: string
  capabilities: { control: boolean; clipboard: boolean }
  pointer: 'tablet' | 'relative-only'
}

export type ConsoleSessionFactory = (signal: AbortSignal) => Promise<ConsoleSession>

export type ConsoleClipboardState = 'agent-connected' | 'agent-disconnected' | 'unavailable'

/** Why the clipboard cannot work on this machine, as the console info reports it. */
export type ConsoleClipboardReason =
  'no-channel' | 'spice-agent-channel' | 'host-too-old' | 'copypaste-off' | 'restart-required'

const consoleCloseReasons = [
  'machine_stopped',
  'idle',
  'expired',
  'closed',
  'revoked',
  'denied',
  'upstream_failed',
  // The agent that connects to a remote desktop is away, or cannot do it.
  'agent_unavailable',
  'console_auth_unsupported',
  'protocol_error',
  'limit',
  'slow_client',
  'unverified',
  'workflow',
  // Another certificate or host key than the remembered one. Nothing opens until a person trusts it.
  'identity_changed',
  // Why there is no connection to a computer. The first two are for when nobody can say more.
  'remote_target_not_allowed',
  'remote_target_unreachable',
  'remote_name_unknown',
  'remote_own_address',
  'remote_container_address',
  'remote_reserved_address',
  'remote_connection_refused',
  'remote_no_route',
  'remote_timed_out',
  'remote_handshake_failed',
  'remote_no_common_algorithm',
  'remote_session_refused',
  // The computer said no. The orchestrator hears it for VNC and SSH, and the browser for Remote Desktop.
  'sign_in_refused',
  // Endings only the browser learns, from the guest's own answer.
  'sign_in_not_allowed',
  'guest_ended'
] as const

export type ConsoleCloseReason = (typeof consoleCloseReasons)[number]

/** What a closed console shows: a reason from the closed list, or `lost` when the connection ended without one. */
export type ConsoleClosure = ConsoleCloseReason | 'lost'

/** Rebroid cannot connect to the computer as it is set up. Another attempt ends the same way. */
export const unavailableClosures: readonly ConsoleClosure[] = [
  'console_auth_unsupported',
  'protocol_error',
  'limit',
  'remote_target_not_allowed',
  'remote_name_unknown',
  'remote_own_address',
  'remote_container_address',
  'remote_reserved_address',
  'remote_no_common_algorithm',
  'remote_session_refused'
]

const isCloseReason = (value: string): value is ConsoleCloseReason =>
  (consoleCloseReasons as readonly string[]).includes(value)

/** The reason a socket closed with. An unknown or missing reason, such as a dropped network, reads as `lost`. */
export const consoleClosureOf = (reason: string): ConsoleClosure => (isCloseReason(reason) ? reason : 'lost')

/** Whether the closed state offers Reconnect: a revoked or denied console stays closed until the page reloads. */
export const closureOffersReconnect = (closure: ConsoleClosure) => closure !== 'revoked' && closure !== 'denied'

/** Whether a failed mint says the account may not see this console, or no longer. */
export const isAccessRefusal = (error: unknown) =>
  error instanceof ActionResultError && (error.failure.status === 401 || error.failure.status === 403)

/** Closures that say nothing against a new session, so the player opens one by itself. */
const passingClosures: readonly ConsoleClosure[] = [
  'lost',
  'closed',
  'upstream_failed',
  'agent_unavailable',
  'remote_target_unreachable',
  'remote_connection_refused',
  'remote_no_route',
  'remote_timed_out',
  'remote_handshake_failed',
  'slow_client',
  'unverified'
]

export const closureReconnects = (closure: ConsoleClosure) => passingClosures.includes(closure)

/** The conditions that replace the screen before or instead of a session. */
export type ConsoleBlockKind =
  'stopped' | 'setup-required' | 'restart-required' | 'unreachable' | 'forwarding-refused' | 'session-limit'

const blockForCode: Record<string, ConsoleBlockKind> = {
  console_unavailable_state: 'stopped',
  console_setup_required: 'setup-required',
  console_restart_required: 'restart-required',
  console_unreachable: 'unreachable',
  console_forwarding_refused: 'forwarding-refused',
  console_session_limit: 'session-limit'
}

const orchestratorKeyPrefix = 'errors.orchestrator.'

/** The orchestrator's own code for a refusal, or null for any other failure. */
export const orchestratorRefusal = (error: unknown) => {
  const key = error instanceof ActionResultError ? error.failure.messageKey : undefined
  return key?.startsWith(orchestratorKeyPrefix) ? key.slice(orchestratorKeyPrefix.length) : null
}

/** The in-place state a failed mint stands for, or null when the failure is not one of the console's own. */
export const consoleBlockFromError = (error: unknown): ConsoleBlockKind | null => {
  const code = orchestratorRefusal(error)
  return code === null ? null : (blockForCode[code] ?? null)
}

/**
 * Whether a failed mint can succeed unchanged: the web app gave no readable answer, or it or the orchestrator failed.
 * A refusal stays.
 */
export const isPassingMintFailure = (error: unknown) => {
  if (!(error instanceof ActionResultError)) return true
  const { status, code } = error.failure
  return status === undefined ? code === 'internal' : status >= 500
}

export const scalingModes = ['fit', 'native', 'resize'] as const
export type ConsoleScalingMode = (typeof scalingModes)[number]

/** What an automation using the machine does to the console. */
export type ConsoleAutomationState = { active: boolean; viewerInput: 'allow' | 'block' }

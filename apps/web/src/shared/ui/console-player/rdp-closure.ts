import { closureReconnects, consoleClosureOf, type ConsoleClosure } from './console-session'

/** The kinds of the package's errors. Its types name them, but it exports no values. */
const errorKind = {
  general: 0,
  wrongPassword: 1,
  logonFailure: 2,
  accessDenied: 3,
  gateway: 4,
  gatewayConnection: 5,
  negotiationFailure: 6
} as const

/** What the orchestrator answers when the guest speaks no RDP that both sides know. */
const negotiationFailed = 2

/** How the session's socket ended, or null while it is open. */
export type RdpSocketEnd = { reason: string } | null

const callIfThere = (target: unknown, method: string): unknown => {
  if (typeof target !== 'object' || target === null) return undefined
  const member = (target as Record<string, unknown>)[method]
  return typeof member === 'function' ? (member as () => unknown).call(target) : undefined
}

const gatewayCode = (error: unknown) => {
  const details = callIfThere(error, 'rdcleanpathDetails')
  return typeof details === 'object' && details !== null && 'errorCode' in details ? details.errorCode : undefined
}

/**
 * Why a Remote Desktop session that failed is closed: what the guest said, then what the orchestrator said.
 * `connected` says whether the guest had accepted the sign-in.
 */
export const rdpFailureClosure = (error: unknown, socket: RdpSocketEnd, connected: boolean): ConsoleClosure => {
  // Nobody was asked for a sign-in yet, and the player only knows that the connection failed.
  if (socket?.reason === 'identity_changed') return 'identity_changed'
  const kind = callIfThere(error, 'kind')
  if (kind === errorKind.wrongPassword || kind === errorKind.logonFailure) return 'sign_in_refused'
  if (kind === errorKind.accessDenied) return 'sign_in_not_allowed'
  // Another attempt would end the same way.
  if (kind === errorKind.negotiationFailure || gatewayCode(error) === negotiationFailed) return 'protocol_error'
  const closure = consoleClosureOf(socket?.reason ?? '')
  // Some guests hang up on a wrong password without a word. Repeating it by itself could lock the account.
  if (closure === 'upstream_failed' && kind === errorKind.general && !connected) return 'protocol_error'
  if (closure !== 'lost') return closure
  if (kind === errorKind.gateway || kind === errorKind.gatewayConnection) return 'upstream_failed'
  return socket ? 'lost' : 'protocol_error'
}

/** Why a session that ended in order is closed. The guest ends one when a person signs out, or signs in elsewhere. */
export const rdpEndClosure = (socket: RdpSocketEnd): ConsoleClosure => {
  const closure = consoleClosureOf(socket?.reason ?? '')
  return closureReconnects(closure) ? 'guest_ended' : closure
}

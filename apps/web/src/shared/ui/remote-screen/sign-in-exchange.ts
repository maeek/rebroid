import {
  remoteDesktopKeyProblems,
  remoteDesktopLimits,
  type RemoteDesktopClientMessage,
  type RemoteDesktopKeyProblem,
  type RemoteDesktopServerMessage
} from '@rebroid/core/contracts/remote-desktop-values'
import type { SessionSignIn } from '@/shared/ui/console-player/console-screen-props'

/** What a person typed for VNC or SSH. It goes over the session's socket and nowhere else. */
export type SocketCredentials = Omit<Extract<RemoteDesktopClientMessage, { type: 'sign-in' }>, 'type'>

/** The questions of an SSH server. `number` tells one round from the next. */
export type SignInPrompts = Omit<Extract<RemoteDesktopServerMessage, { type: 'prompts' }>, 'type'> & { number: number }

/** The computer turned a sign-in away, or its private key never got that far. */
type SignInProblem = 'refused' | RemoteDesktopKeyProblem

export type SignInHandlers = {
  /**
   * The computer wants a sign-in. `problem` says what was wrong with the one this connection sent before, and `command`
   * what an SSH connection runs with it. It is empty for a shell, and always for VNC.
   */
  onSignInNeeded: (
    problem: SignInProblem | null,
    answer: (credentials: SocketCredentials) => void,
    command: string
  ) => void
  /** The private key of the saved sign-in is encrypted, and only its passphrase is wanted. `wrong` is about the last one. */
  onPassphraseNeeded: (wrong: boolean, answer: (passphrase: string) => void) => void
  onPrompts: (prompts: SignInPrompts, answer: (answers: string[]) => void) => void
  /** The next message is the first of the screen or terminal. */
  onReady: (encrypted: boolean) => void
  /** The sign-in is over without `ready`: the socket closed with this reason, or the screen went away (null). */
  onEnded: (reason: string | null) => void
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const isPrompt = (value: unknown): value is { text: string; echo: boolean } =>
  isRecord(value) && typeof value.text === 'string' && typeof value.echo === 'boolean'

type SignInFields = Extract<RemoteDesktopServerMessage, { type: 'sign-in-needed' }>['fields']

const isSignInFields = (value: unknown): value is SignInFields =>
  value === 'passphrase' || value === 'password' || value === 'username-password'

const parsed = (data: unknown): unknown => {
  if (typeof data !== 'string') return null
  try {
    return JSON.parse(data)
  } catch {
    return null
  }
}

/** The message before the screen that this data is, or null when it is none. */
export const signInMessage = (data: unknown): Exclude<RemoteDesktopServerMessage, { type: 'exit' }> | null => {
  const message = parsed(data)
  if (!isRecord(message)) return null
  const { type, fields, problem, command, encrypted, name, instructions, prompts } = message
  if (type === 'sign-in-needed' && isSignInFields(fields)) {
    // Nobody signs in for a command that cannot be shown.
    if (command !== undefined && typeof command !== 'string') return null
    return { type, fields, problem: remoteDesktopKeyProblems.find(known => known === problem), command }
  }
  if (type === 'ready' && typeof encrypted === 'boolean') return { type, encrypted }
  if (type !== 'prompts' || typeof name !== 'string' || typeof instructions !== 'string') return null
  if (!Array.isArray(prompts) || prompts.length > remoteDesktopLimits.prompts || !prompts.every(isPrompt)) return null
  return { type, name, instructions, prompts }
}

/** The part of a VNC or SSH session before its first picture or output, which the orchestrator signs in with. */
export const signInExchange =
  (handlers: SignInHandlers): SessionSignIn =>
  (socket, screen) => {
    let signedIn = false
    let rounds = 0
    let over = false

    const send = (message: RemoteDesktopClientMessage) => {
      if (!over && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
    }
    const stop = () => {
      over = true
      socket.removeEventListener('message', receive)
      socket.removeEventListener('close', closed)
    }
    const end = (reason: string | null) => {
      if (over) return
      stop()
      handlers.onEnded(reason)
    }
    const receive = ({ data }: MessageEvent<unknown>) => {
      const message = signInMessage(data)
      if (!message) {
        end('protocol_error')
        screen.failed()
        return
      }
      if (message.type === 'ready') {
        stop()
        handlers.onReady(message.encrypted)
        screen.ready()
        return
      }
      if (message.type === 'sign-in-needed') {
        // Without an answer before, it is about the saved sign-in.
        const problem = message.problem ?? (signedIn ? 'refused' : null)
        const answer = (credentials: SocketCredentials) => {
          signedIn = true
          send({ type: 'sign-in', ...credentials })
        }
        if (message.fields === 'passphrase')
          handlers.onPassphraseNeeded(problem === 'passphrase', passphrase => answer({ passphrase }))
        else handlers.onSignInNeeded(problem, answer, message.command ?? '')
        return
      }
      const answer = (answers: string[]) => send({ type: 'answers', answers })
      rounds += 1
      // Servers may ask nothing, and wait for the answer to it.
      if (message.prompts.length === 0) answer([])
      else {
        const { name, instructions, prompts } = message
        handlers.onPrompts({ name, instructions, prompts, number: rounds }, answer)
      }
    }
    const closed = ({ reason }: CloseEvent) => end(reason)

    socket.addEventListener('message', receive)
    socket.addEventListener('close', closed)
    return () => end(null)
  }

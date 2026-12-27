'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslations } from 'next-intl'
import { createPortal } from 'react-dom'
import { useFailureText } from '@/hooks/use-failure-text'
import { closureOffersReconnect, type ConsoleClosure } from '@/shared/ui/console-player/console-session'
import { useConsoleConnection } from '@/shared/ui/console-player/use-console-connection'
import { MachineFileBrowser } from '@/shared/ui/machine-files/machine-file-browser'
import { sessionFilesOf } from '@/shared/ui/machine-files/session-files'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'
import { useRemoteScreenTexts } from './use-remote-screen-texts'
import { useRemoteSignIn } from './use-remote-sign-in'
import type { RemoteScreenProps } from './types'
import type { SessionSignIn } from '@/shared/ui/console-player/console-screen-props'

/** The orchestrator gives a computer 15 seconds for each step of a sign-in, and closes the socket itself. */
const stepLimitMs = 30_000

const allCapabilities = { control: true, clipboard: true }

/** The socket of a session without a screen. The files are there for as long as it is open. */
const useSessionSocket = (
  url: string | undefined,
  signIn: SessionSignIn | undefined,
  { onReady, onClosed }: { onReady: () => void; onClosed: (reason: string) => void }
) => {
  const start = useEffectEvent((address: string) => {
    const socket = new WebSocket(address)
    let live = true
    const end = (reason: string) => {
      if (!live) return
      live = false
      onClosed(reason)
    }
    const stopSignIn = signIn?.(socket, {
      ready: onReady,
      failed: () => {
        end('protocol_error')
        socket.close()
      }
    })
    socket.addEventListener('close', ({ reason }) => end(reason))
    return () => {
      live = false
      stopSignIn?.()
      socket.close()
    }
  })
  useEffect(() => {
    if (!url) return
    let stop: (() => void) | undefined
    // A session opens once. Starting after a tick lets a development remount cancel the first attempt unspent.
    const timer = window.setTimeout(() => {
      stop = start(url)
    }, 0)
    return () => {
      window.clearTimeout(timer)
      stop?.()
    }
  }, [url])
}

/**
 * The files of a computer over SSH, without its terminal. The session is one of its own and stays open for as long as
 * this is mounted, while the files show in `place`: a page can keep it as its sections change. Give it a `key` of the
 * target: what a person typed for one computer must never reach another.
 */
export const RemoteFiles = ({
  place,
  name,
  username,
  signInId,
  options,
  createSession,
  sessionsUrl,
  readIdentity,
  onTrust,
  onWithdrawn,
  chooseSignIn,
  connectAtOnce,
  machineRunning = true,
  stopped,
  prompt: callersPrompt = null,
  onClosure,
  children
}: Pick<
  RemoteScreenProps,
  | 'name'
  | 'username'
  | 'signInId'
  | 'options'
  | 'createSession'
  | 'sessionsUrl'
  | 'readIdentity'
  | 'onTrust'
  | 'onWithdrawn'
  | 'chooseSignIn'
  | 'connectAtOnce'
  | 'machineRunning'
  | 'prompt'
  | 'children'
> & {
  /** Where the files show. Null while nobody looks at them: nothing is asked then. */
  place: HTMLElement | null
  /** What to say while the computer is off. */
  stopped: { title: string; actions?: StateViewAction[] }
  onClosure?: (closure: ConsoleClosure | null) => void
}) => {
  const t = useTranslations('remoteScreen')
  const actions = useTranslations('virtualMachines.console.actions')
  const failure = useFailureText()
  const texts = useRemoteScreenTexts(name)
  const signIn = useRemoteSignIn({
    protocol: 'ssh',
    name,
    username,
    signInId,
    options,
    createSession,
    readIdentity,
    onTrust,
    onWithdrawn,
    chooseSignIn,
    connectAtOnce,
    texts,
    asksAtOnce: place !== null,
    mayAsk: machineRunning && place !== null && !callersPrompt
  })
  const prompt = callersPrompt ?? signIn.prompt
  const waits = prompt && !prompt.live ? 'prompt' : null
  const { phase, reconnecting, connect, disconnect, connected, closed } = useConsoleConnection({
    createSession: async signal => ({
      protocol: 'ssh',
      url: await signIn.open(signal),
      capabilities: allCapabilities,
      pointer: 'tablet'
    }),
    block: machineRunning ? waits : 'stopped',
    machineRunning,
    held: signIn.signingIn,
    stepLimitMs
  })
  const session =
    machineRunning && !waits && (phase.kind === 'connecting' || phase.kind === 'connected') ? phase.session : null
  useSessionSocket(session?.url, signIn.signIn, {
    onReady: () => {
      connected()
      signIn.onOpened()
    },
    onClosed: reason => closed(reason, signIn.mayReconnect())
  })

  const closure = phase.kind === 'closed' && machineRunning && !prompt ? phase.closure : null
  const reportClosure = useEffectEvent((value: ConsoleClosure | null) => {
    signIn.onClosure(value)
    onClosure?.(value)
  })
  useEffect(() => reportClosure(closure), [closure])

  // Another session has other files.
  const [files, setFiles] = useState<{ url: string; source: ReturnType<typeof sessionFilesOf> } | null>(null)
  const openUrl = phase.kind === 'connected' ? session?.url : undefined
  if (openUrl !== files?.url) setFiles(openUrl ? { url: openUrl, source: sessionFilesOf(sessionsUrl, openUrl) } : null)

  const cancel: StateViewAction = {
    label: actions('cancel'),
    onClick: () => {
      disconnect()
      signIn.onDisconnect()
    }
  }
  const anotherSignIn = signIn.anotherSignIn ? [signIn.anotherSignIn] : []
  const state = (): Omit<React.ComponentProps<typeof StateView>, 'scope'> => {
    if (!machineRunning) return { kind: 'empty', ...stopped }
    if (prompt) {
      const [first, ...others] = prompt.actions
      const asked: StateViewAction[] = first ? [{ ...first, variant: 'primary' }, ...others] : []
      return {
        kind: 'empty',
        title: prompt.name === 'start' ? t('sessionFiles.start') : prompt.title,
        description: prompt.name === 'start' ? t('sessionFiles.startDescription', { name }) : prompt.description,
        actions: prompt.live ? [...asked, cancel] : asked
      }
    }
    switch (phase.kind) {
      case 'failed':
        return {
          kind: 'error',
          title: texts.failed,
          description: failure.message(phase.error),
          actions: [{ label: actions('retry'), onClick: connect, retry: true }]
        }
      case 'closed':
        return {
          kind: 'empty',
          title: texts.closed(phase.closure),
          actions: closureOffersReconnect(phase.closure)
            ? [{ label: actions('reconnect'), onClick: connect, variant: 'primary' }, ...anotherSignIn]
            : []
        }
      case 'disconnected':
        return {
          kind: 'empty',
          title: texts.disconnected,
          actions: [{ label: actions('connect'), onClick: connect, variant: 'primary' }, ...anotherSignIn]
        }
      default:
        return {
          kind: 'loading',
          title: reconnecting ? texts.reconnecting : texts.connecting,
          description: reconnecting?.closure ? texts.closed(reconnecting.closure) : undefined,
          actions: reconnecting ? [{ label: actions('reconnectNow'), onClick: connect }, cancel] : [cancel]
        }
    }
  }

  return (
    <>
      {place
        ? createPortal(
            files && files.url === openUrl ? (
              <MachineFileBrowser source={files.source} />
            ) : (
              <StateView
                scope='section'
                artwork='files'
                {...state()}
              />
            ),
            place
          )
        : null}
      {signIn.dialogs}
      {children}
    </>
  )
}

'use client'

import { useEffect, useRef, useState } from 'react'
import { clampTerminalFontSize, terminalFontSizes } from './terminal-font-size'
import { connectTerminal, createTerminal, pasteText, type TerminalView } from './terminal-session'
import type { SessionSignIn } from '@/shared/ui/console-player/console-screen-props'

export type TerminalStatus = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error'

export type TerminalMessages = {
  inputOverflow: string
  exited: string
  exitedWithCode: (code: number) => string
  ended: string
  connectFailed: string
  initFailed: string
  disconnected: string
}

/** A terminal in the element of `host`, its connection and what to say about it. */
export const useTerminal = ({
  messages,
  signIn
}: {
  messages: TerminalMessages
  /** Signs in over the socket before the terminal starts. */
  signIn?: SessionSignIn
}) => {
  const host = useRef<HTMLDivElement>(null)
  const attempt = useRef<AbortController | null>(null)
  const view = useRef<TerminalView | null>(null)
  const [status, setStatus] = useState<TerminalStatus>('idle')
  const [message, setMessage] = useState('')
  const [connectedAt, setConnectedAt] = useState<number | null>(null)
  /** Whether a terminal screen is open, so its output stays visible after the session ends. */
  const [hasScreen, setHasScreen] = useState(false)
  const [fontSize, setFontSizeState] = useState<number>(terminalFontSizes.initial)

  useEffect(() => () => attempt.current?.abort(), [])

  /** Opens a new terminal on a `wss:` URL, in place of the last one. */
  const connect = async (url: string | URL) => {
    const element = host.current
    if (!element) return
    attempt.current?.abort()
    const controller = new AbortController()
    attempt.current = controller
    const { signal } = controller
    let opened: TerminalView | null = null
    let socket: WebSocket | undefined
    let stop: (() => void) | undefined
    const close = () => {
      stop?.()
      socket?.close()
      opened?.terminal.dispose()
      view.current = null
      setHasScreen(false)
    }
    signal.addEventListener('abort', close, { once: true })
    setStatus('connecting')
    setMessage('')
    setConnectedAt(null)

    try {
      opened = await createTerminal(element, fontSize, signal)
      if (!opened) return
      const { terminal } = opened
      view.current = opened
      setHasScreen(true)
      socket = new WebSocket(url)
      stop = connectTerminal({
        view: opened,
        element,
        socket,
        signIn,
        onReady: () => {
          terminal.focus()
          setStatus('connected')
          setConnectedAt(Date.now())
        },
        onExit: code => setMessage(code === null ? messages.exited : messages.exitedWithCode(code)),
        onEnd: ({ code, reason, ready, exited, overflowed }) => {
          setConnectedAt(null)
          const failed = overflowed || !ready || (code !== 1000 && !exited)
          setStatus(failed ? 'error' : 'disconnected')
          if (overflowed) setMessage(messages.inputOverflow)
          else if (!exited) setMessage(reason || (ready ? messages.ended : messages.connectFailed))
        }
      })
    } catch {
      if (signal.aborted) return
      controller.abort()
      setStatus('error')
      setMessage(messages.initFailed)
    }
  }

  const disconnect = () => {
    attempt.current?.abort()
    setStatus('disconnected')
    setMessage(messages.disconnected)
    setConnectedAt(null)
  }

  const setFontSize = (size: number) => {
    const next = clampTerminalFontSize(size)
    setFontSizeState(next)
    const current = view.current
    if (!current) return
    current.terminal.options.fontSize = next
    current.fit.fit()
  }

  /** Types text at the prompt without running it, so the user still confirms with Enter. */
  const insert = (text: string) => {
    const current = view.current
    if (!current || status !== 'connected') return
    pasteText(current.terminal, text)
    current.terminal.focus()
  }

  return {
    host,
    status,
    message,
    connectedAt,
    hasScreen,
    fontSize,
    connect,
    disconnect,
    setFontSize,
    insert,
    clear: () => view.current?.terminal.clear(),
    selection: () => view.current?.terminal.getSelection() ?? ''
  }
}

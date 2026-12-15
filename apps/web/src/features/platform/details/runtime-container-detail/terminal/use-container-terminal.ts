'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { FitAddon } from '@xterm/addon-fit'
import type { Terminal } from '@xterm/xterm'

export type TerminalStatus = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error'
const frameLimit = 16 * 1024
const inputLimit = 64 * 1024
export const terminalFontSizes = { min: 10, max: 20, initial: 14 } as const

export const useContainerTerminal = (id?: string, startedAt?: string) => {
  const t = useTranslations('platformDetails.terminal.messages')
  const host = useRef<HTMLDivElement>(null)
  const attempt = useRef<AbortController | null>(null)
  const terminalRef = useRef<{ terminal: Terminal; fit: FitAddon } | null>(null)
  const [status, setStatus] = useState<TerminalStatus>('idle')
  const [message, setMessage] = useState('')
  const [connectedAt, setConnectedAt] = useState<number | null>(null)
  /** Whether a terminal screen is open, so its output stays visible after the session ends. */
  const [hasScreen, setHasScreen] = useState(false)
  const [fontSize, setFontSizeState] = useState<number>(terminalFontSizes.initial)

  useEffect(() => () => attempt.current?.abort(), [])

  const connect = async (user: string) => {
    const element = host.current
    if (!id || !startedAt || !element) return
    attempt.current?.abort()
    const controller = new AbortController()
    attempt.current = controller
    const { signal } = controller
    let terminal: Terminal | undefined
    let socket: WebSocket | undefined
    let observer: ResizeObserver | undefined
    const close = () => {
      observer?.disconnect()
      socket?.close()
      terminal?.dispose()
      terminalRef.current = null
      setHasScreen(false)
    }
    signal.addEventListener('abort', close, { once: true })
    setStatus('connecting')
    setMessage('')
    setConnectedAt(null)

    try {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')])
      if (signal.aborted) return
      const style = getComputedStyle(element)
      const term = new Terminal({
        cursorBlink: true,
        disableStdin: true,
        scrollback: 2_000,
        screenReaderMode: true,
        fontSize,
        lineHeight: 1.5,
        // The host uses the design system's monospace stack.
        fontFamily: style.fontFamily,
        linkHandler: { activate: () => undefined },
        theme: {
          background: style.backgroundColor,
          foreground: style.color,
          cursor: style.color,
          selectionBackground: style.getPropertyValue('--terminal-selection').trim() || undefined
        }
      })
      // Ctrl+Shift+C and Ctrl+Shift+V copy and paste, as in desktop terminals; plain Ctrl+C stays an interrupt.
      term.attachCustomKeyEventHandler(event => {
        if (event.type !== 'keydown' || !event.ctrlKey || !event.shiftKey) return true
        if (event.code === 'KeyC') {
          const text = term.getSelection()
          if (text) void navigator.clipboard?.writeText(text).catch(() => undefined)
          return false
        }
        return event.code !== 'KeyV'
      })
      terminal = term
      const fit = new FitAddon()
      term.loadAddon(fit)
      term.open(element)
      fit.fit()
      terminalRef.current = { terminal: term, fit }
      setHasScreen(true)
      const url = new URL(`/terminal/docker/containers/${encodeURIComponent(id)}`, window.location.origin)
      url.protocol = 'wss:'
      url.searchParams.set('startedAt', startedAt)
      if (user) url.searchParams.set('user', user)
      const connection = new WebSocket(url)
      socket = connection
      connection.binaryType = 'arraybuffer'
      let ready = false
      let exited = false
      let failed = false
      const send = (data: object) => {
        if (connection.readyState === WebSocket.OPEN) connection.send(JSON.stringify(data))
      }
      const sendResize = ({ cols, rows }: { cols: number; rows: number }) => {
        if (ready) send({ type: 'resize', cols: Math.min(500, Math.max(2, cols)), rows: Math.min(300, rows) })
      }
      const sendInput = (bytes: Uint8Array<ArrayBuffer>) => {
        if (!ready || connection.readyState !== WebSocket.OPEN) return
        if (connection.bufferedAmount + bytes.length > inputLimit) {
          failed = true
          setMessage(t('inputOverflow'))
          connection.close()
          return
        }
        for (let offset = 0; offset < bytes.length; offset += frameLimit) {
          connection.send(bytes.subarray(offset, offset + frameLimit))
        }
      }
      const encoder = new TextEncoder()
      term.onData(data => sendInput(encoder.encode(data)))
      term.onBinary(data => sendInput(Uint8Array.from(data, char => char.charCodeAt(0))))
      term.onResize(sendResize)
      observer = new ResizeObserver(() => fit.fit())
      observer.observe(element)

      connection.onmessage = ({ data }) => {
        if (signal.aborted) return
        if (data instanceof ArrayBuffer) {
          term.write(new Uint8Array(data), () => send({ type: 'ack', bytes: data.byteLength }))
          return
        }
        if (typeof data !== 'string') return
        let event: { type: 'ready' } | { type: 'exit'; code: number | null }
        try {
          event = JSON.parse(data) as typeof event
        } catch {
          connection.close()
          return
        }
        if (event.type === 'ready') {
          ready = true
          term.options.disableStdin = false
          sendResize(term)
          term.focus()
          setStatus('connected')
          setConnectedAt(Date.now())
        } else if (event.type === 'exit') {
          exited = true
          setMessage(event.code === null ? t('exited') : t('exitedWithCode', { code: event.code }))
        }
      }
      connection.onclose = event => {
        if (signal.aborted) return
        observer?.disconnect()
        term.options.disableStdin = true
        setConnectedAt(null)
        const error = failed || !ready || (event.code !== 1000 && !exited)
        setStatus(error ? 'error' : 'disconnected')
        if (!failed && !exited) {
          setMessage(event.reason || (ready ? t('ended') : t('connectFailed')))
        }
      }
    } catch {
      if (signal.aborted) return
      controller.abort()
      setStatus('error')
      setMessage(t('initFailed'))
    }
  }

  const disconnect = () => {
    attempt.current?.abort()
    setStatus('disconnected')
    setMessage(t('disconnected'))
    setConnectedAt(null)
  }

  const setFontSize = (size: number) => {
    const next = Math.min(terminalFontSizes.max, Math.max(terminalFontSizes.min, size))
    setFontSizeState(next)
    const current = terminalRef.current
    if (!current) return
    current.terminal.options.fontSize = next
    current.fit.fit()
  }

  /** Types text at the prompt without running it, so the user still confirms with Enter. */
  const insert = (text: string) => {
    const current = terminalRef.current
    if (!current || status !== 'connected') return
    current.terminal.paste(text)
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
    clear: () => terminalRef.current?.terminal.clear(),
    selection: () => terminalRef.current?.terminal.getSelection() ?? '',
    focus: () => terminalRef.current?.terminal.focus()
  }
}

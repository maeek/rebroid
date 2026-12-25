'use client'

import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import { toast } from '@/hooks/use-toast'
import { terminalFontSizes } from './terminal-font-size'
import { TerminalKeyBar } from './terminal-key-bar'
import { terminalKeyInput, withCtrl, type TerminalKey } from './terminal-keys'
import { connectTerminal, createTerminal, pasteText, visibleText, type TerminalView } from './terminal-session'
import type { ConsoleScreenProps } from '@/shared/ui/console-player/console-screen-props'

/** A shell in the console player, in the place of a machine's picture. */
const TerminalScreen = ({
  handle,
  url,
  signIn,
  terminal: { fontSize, keys } = { fontSize: terminalFontSizes.initial, keys: true },
  onConnected,
  onPainted,
  onClosed,
  onLeave
}: ConsoleScreenProps) => {
  const t = useTranslations('remoteScreen.terminal')
  const target = useRef<HTMLDivElement>(null)
  const view = useRef<TerminalView | null>(null)
  const tooLong = () => {
    toast({ title: t('tooLong') })
  }
  const callbacks = useRef({ signIn, onConnected, onPainted, onClosed, onLeave, tooLong })
  const options = useRef({ fontSize, ctrl: false })
  const [ready, setReady] = useState(false)
  const [ctrl, setCtrl] = useState(false)
  const desktop = useDesktopViewport() === true
  const touch = useCoarsePointer()

  useEffect(() => {
    callbacks.current = { signIn, onConnected, onPainted, onClosed, onLeave, tooLong }
    options.current = { fontSize, ctrl }
  })

  useEffect(() => {
    const element = target.current
    if (!element) return
    const leaving = new AbortController()
    const { signal } = leaving

    const start = async () => {
      const opened = await createTerminal(element, options.current.fontSize, signal, () => callbacks.current.onLeave())
      if (!opened) return
      view.current = opened
      const socket = new WebSocket(url)
      const stop = connectTerminal({
        view: opened,
        element,
        socket,
        signIn: callbacks.current.signIn,
        mapInput: text => {
          if (!options.current.ctrl) return text
          options.current.ctrl = false
          setCtrl(false)
          return withCtrl(text)
        },
        onTooLong: () => callbacks.current.tooLong(),
        onReady: () => {
          setReady(true)
          callbacks.current.onConnected()
          // A shell has no picture to wait for.
          callbacks.current.onPainted(null)
          if (document.activeElement === document.body) opened.terminal.focus()
        },
        onEnd: ({ reason, exited }) =>
          callbacks.current.onClosed({
            reason: exited ? 'guest_ended' : reason,
            focused: element.contains(document.activeElement),
            picture: null
          })
      })
      signal.addEventListener('abort', () => {
        view.current = null
        stop()
        socket.close()
        opened.terminal.dispose()
      })
    }

    // A session opens once. Starting after a tick lets a development remount cancel the first attempt unspent.
    const timer = window.setTimeout(() => {
      start().catch(() => {
        if (!signal.aborted) callbacks.current.onClosed({ reason: 'protocol_error', focused: false, picture: null })
      })
    }, 0)
    return () => {
      window.clearTimeout(timer)
      leaving.abort()
    }
  }, [url])

  useEffect(() => {
    if (!view.current) return
    view.current.terminal.options.fontSize = fontSize
    view.current.fit.fit()
  }, [fontSize])

  const press = (key: TerminalKey) => {
    const terminal = view.current?.terminal
    if (!terminal) return
    const applicationArrows = terminal.modes.applicationCursorKeysMode
    options.current.ctrl = false
    setCtrl(false)
    terminal.input(terminalKeyInput(key, { ctrl, applicationArrows }))
  }

  useImperativeHandle(
    handle,
    () => ({
      focus: () => view.current?.terminal.focus(),
      guestSize: () => null,
      selection: () => {
        const terminal = view.current?.terminal
        if (!terminal) return ''
        return terminal.getSelection() || (touch ? visibleText(terminal) : '')
      },
      pasteClipboard: text => {
        if (view.current) pasteText(view.current.terminal, text)
      }
    }),
    [touch]
  )

  return (
    <div
      data-slot='console-screen'
      className='flex size-full flex-col bg-terminal text-terminal-foreground'
    >
      {/* The terminal takes the size of its own element, which must have no padding. */}
      <div className='min-h-0 flex-1 px-2 py-1.5'>
        <div
          ref={target}
          className='size-full overflow-hidden bg-terminal font-mono'
        />
      </div>
      {keys && (touch || !desktop) ? (
        <TerminalKeyBar
          ctrl={ctrl}
          disabled={!ready}
          onCtrl={setCtrl}
          onKey={press}
        />
      ) : null}
    </div>
  )
}

export default TerminalScreen

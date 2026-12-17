'use client'

import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import RFB from '@novnc/novnc'
import { keysymOfCharacter, type ConsoleChord, type ConsoleKey } from './console-keys'
import type { ConsoleScalingMode } from './console-session'

export type ConsoleScreenHandle = {
  /** Presses a chord: every key down in order, then up in reverse. */
  sendChord: (chord: ConsoleChord) => void
  /** Types text, one key press per character. */
  sendText: (text: string) => void
  /** Presses and releases one key. */
  tapKey: (key: ConsoleKey) => void
  pasteClipboard: (text: string) => void
  focus: () => void
  /** The guest's framebuffer size, or null before the first frame. */
  guestSize: () => { width: number; height: number } | null
}

const socketClosed = 3

type ConsoleScreenProps = {
  /** The handle for input and clipboard. A prop rather than `ref`, which `next/dynamic` does not forward. */
  handle: Ref<ConsoleScreenHandle>
  /** The session's URL. The screen opens the socket itself, so it can read the close code and reason. */
  url: string
  viewOnly: boolean
  scaling: ConsoleScalingMode
  onConnected: () => void
  onClosed: (event: { code: number; reason: string }) => void
  onClipboard: (text: string) => void
}

/**
 * The noVNC screen. It is the only module that imports noVNC, and the player loads it client-side only, so the
 * library never reaches the server bundle.
 */
const ConsoleScreen = ({ handle, url, viewOnly, scaling, onConnected, onClosed, onClipboard }: ConsoleScreenProps) => {
  const target = useRef<HTMLDivElement>(null)
  const client = useRef<RFB | null>(null)
  const callbacks = useRef({ onConnected, onClosed, onClipboard })
  const options = useRef({ viewOnly, scaling })

  useEffect(() => {
    callbacks.current = { onConnected, onClosed, onClipboard }
    options.current = { viewOnly, scaling }
  })

  useEffect(() => {
    const element = target.current
    if (!element) return
    let live = true
    let teardown: (() => void) | undefined

    const start = () => {
      const socket = new WebSocket(url)
      const rfb = new RFB(element, socket, { shared: true })
      client.current = rfb
      rfb.background = 'rgb(0, 0, 0)'
      rfb.showDotCursor = true
      rfb.viewOnly = options.current.viewOnly
      rfb.scaleViewport = options.current.scaling !== 'native'
      rfb.resizeSession = options.current.scaling === 'resize' && !options.current.viewOnly

      const connected = () => {
        if (live) callbacks.current.onConnected()
      }
      const clipboard = (event: CustomEvent<{ text: string }>) => {
        if (live) callbacks.current.onClipboard(event.detail.text)
      }
      const closed = (event: CloseEvent) => {
        if (live) callbacks.current.onClosed({ code: event.code, reason: event.reason })
      }
      rfb.addEventListener('connect', connected)
      rfb.addEventListener('clipboard', clipboard)
      socket.addEventListener('close', closed)

      teardown = () => {
        rfb.removeEventListener('connect', connected)
        rfb.removeEventListener('clipboard', clipboard)
        socket.removeEventListener('close', closed)
        client.current = null
        // noVNC logs an error when asked to disconnect a connection that already ended.
        if (socket.readyState !== socketClosed) rfb.disconnect()
      }
    }

    // A session opens once. Starting after a tick lets a development remount cancel the first attempt unspent.
    const timer = window.setTimeout(start, 0)
    return () => {
      live = false
      window.clearTimeout(timer)
      teardown?.()
    }
  }, [url])

  useEffect(() => {
    const rfb = client.current
    if (!rfb) return
    rfb.viewOnly = viewOnly
    rfb.scaleViewport = scaling !== 'native'
    rfb.resizeSession = scaling === 'resize' && !viewOnly
  }, [viewOnly, scaling])

  useImperativeHandle(
    handle,
    () => ({
      sendChord: chord => {
        const rfb = client.current
        if (!rfb) return
        for (const { keysym, code } of chord) rfb.sendKey(keysym, code, true)
        for (const { keysym, code } of [...chord].reverse()) rfb.sendKey(keysym, code, false)
      },
      sendText: text => {
        const rfb = client.current
        if (!rfb) return
        for (const character of text) {
          if (character === '\n') rfb.sendKey(0xff0d, 'Enter')
          else rfb.sendKey(keysymOfCharacter(character), null)
        }
      },
      tapKey: ({ keysym, code }) => client.current?.sendKey(keysym, code),
      pasteClipboard: text => client.current?.clipboardPasteFrom(text),
      focus: () => client.current?.focus(),
      guestSize: () => {
        const canvas = target.current?.querySelector('canvas')
        return canvas && canvas.width > 0 && canvas.height > 0 ? { width: canvas.width, height: canvas.height } : null
      }
    }),
    []
  )

  return (
    <div
      ref={target}
      data-slot='console-screen'
      className='size-full'
    />
  )
}

export default ConsoleScreen

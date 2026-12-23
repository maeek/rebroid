'use client'

import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import RFB from '@novnc/novnc'
import { findsPicture, holdPicture, type HeldPicture } from '@/shared/ui/screen-stage/held-picture'
import { consoleTextChords } from './console-text'
import type { ConsoleChord, ConsoleKey } from './console-keys'
import type { ConsoleScalingMode } from './console-session'
import type { VirtualMachineKeyboardLayout } from '@/shared/contracts/virtual-machines'

export type ConsoleScreenHandle = {
  /** Presses a chord: every key down in order, then up in reverse. */
  sendChord: (chord: ConsoleChord) => void
  /** Types text on a guest with this keyboard layout. Returns the characters the layout has no key for. */
  sendText: (text: string, layout: VirtualMachineKeyboardLayout) => string
  /** Presses and releases one key. */
  tapKey: (key: ConsoleKey) => void
  pasteClipboard: (text: string) => void
  focus: () => void
  /** The guest's framebuffer size, or null before the first frame. */
  guestSize: () => { width: number; height: number } | null
}

const socketClosed = 3
/** How often a connected screen is checked for its first picture. */
const firstPictureCheckMs = 80

/**
 * noVNC copies between the browser's and the guest's clipboard by itself where the browser allows it, and then reports
 * no received text. It has no option for that, so this gives it the answer of a browser that does not allow it.
 */
const turnOffClipboardSync = (rfb: RFB) => {
  const { _asyncClipboard: sync } = rfb as unknown as { _asyncClipboard?: { _isAvailable: boolean | null } }
  if (sync) sync._isAvailable = false
}

const press = (rfb: RFB, chord: ConsoleChord) => {
  for (const { keysym, code } of chord) rfb.sendKey(keysym, code, true)
  for (const { keysym, code } of [...chord].reverse()) rfb.sendKey(keysym, code, false)
}

type ConsoleScreenProps = {
  /** The handle for input and clipboard. A prop rather than `ref`, which `next/dynamic` does not forward. */
  handle: Ref<ConsoleScreenHandle>
  /** The session's URL. The screen opens the socket itself, so it can read the close code and reason. */
  url: string
  viewOnly: boolean
  scaling: ConsoleScalingMode
  onConnected: () => void
  /** The guest shows this picture, or the person already uses the screen without one. May come more than once. */
  onPainted: (picture: HeldPicture | null) => void
  /** `focused` says whether the screen had the keyboard focus, and `picture` is the last one it showed. */
  onClosed: (event: { reason: string; focused: boolean; picture: HeldPicture | null }) => void
  /** The player takes the screen away while it still shows a picture. */
  onTaken: (picture: HeldPicture) => void
  onClipboard: (text: string) => void
}

/**
 * The noVNC screen. It is the only module that imports noVNC, and the player loads it client-side only, so the
 * library never reaches the server bundle.
 */
const ConsoleScreen = ({
  handle,
  url,
  viewOnly,
  scaling,
  onConnected,
  onPainted,
  onClosed,
  onTaken,
  onClipboard
}: ConsoleScreenProps) => {
  const target = useRef<HTMLDivElement>(null)
  const client = useRef<RFB | null>(null)
  const callbacks = useRef({ onConnected, onPainted, onClosed, onTaken, onClipboard })
  const options = useRef({ viewOnly, scaling })

  useEffect(() => {
    callbacks.current = { onConnected, onPainted, onClosed, onTaken, onClipboard }
    options.current = { viewOnly, scaling }
  })

  // A layout effect's cleanup runs while the canvas is still in its place.
  useLayoutEffect(() => {
    const element = target.current
    return () => {
      const picture = element && holdPicture(element.querySelector('canvas'), element)
      if (picture) callbacks.current.onTaken(picture)
    }
  }, [])

  useEffect(() => {
    const element = target.current
    if (!element) return
    let live = true
    let teardown: (() => void) | undefined

    const start = () => {
      const socket = new WebSocket(url)
      // Before noVNC's own listener, which removes the canvas and the focus with it.
      let focused = false
      let picture: HeldPicture | null = null
      socket.addEventListener('close', () => {
        focused = element.contains(document.activeElement)
        picture = holdPicture(element.querySelector('canvas'), element)
      })
      const rfb = new RFB(element, socket, { shared: true })
      client.current = rfb
      turnOffClipboardSync(rfb)
      rfb.background = 'rgb(0, 0, 0)'
      rfb.showDotCursor = true
      rfb.viewOnly = options.current.viewOnly
      rfb.scaleViewport = options.current.scaling !== 'native'
      rfb.resizeSession = options.current.scaling === 'resize' && !options.current.viewOnly

      let firstPicture: number | undefined
      let disconnected = false
      const connected = () => {
        if (!live) return
        callbacks.current.onConnected()
        const sampler = document.createElement('canvas')
        const lookIn = (ms: number) => {
          firstPicture = window.setTimeout(() => void look(), ms)
        }
        const look = async () => {
          const from = performance.now()
          const canvas = element.querySelector('canvas')
          const found = canvas !== null && (await findsPicture(canvas, sampler))
          if (!live || disconnected) return
          if (found) callbacks.current.onPainted(holdPicture(canvas, element))
          // A browser that is slow to answer is asked less often.
          else lookIn(Math.max(firstPictureCheckMs, (performance.now() - from) * 4))
        }
        lookIn(firstPictureCheckMs)
      }
      const clipboard = (event: CustomEvent<{ text: string }>) => {
        if (live) callbacks.current.onClipboard(event.detail.text)
      }
      const closed = (event: CloseEvent) => {
        disconnected = true
        window.clearTimeout(firstPicture)
        if (live) callbacks.current.onClosed({ reason: event.reason, focused, picture })
      }
      rfb.addEventListener('connect', connected)
      rfb.addEventListener('clipboard', clipboard)
      socket.addEventListener('close', closed)

      teardown = () => {
        window.clearTimeout(firstPicture)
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
        if (client.current) press(client.current, chord)
      },
      sendText: (text, layout) => {
        const rfb = client.current
        if (!rfb) return ''
        const { chords, untyped } = consoleTextChords(text, layout)
        for (const chord of chords) press(rfb, chord)
        return untyped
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
      onKeyDownCapture={() => onPainted(null)}
      onPointerDownCapture={() => onPainted(null)}
    />
  )
}

export default ConsoleScreen

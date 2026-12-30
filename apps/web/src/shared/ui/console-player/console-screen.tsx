'use client'

import { useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import RFB from '@novnc/novnc'
import { holdPicture, type HeldPicture } from '@/shared/ui/screen-stage/held-picture'
import { syncConsoleClipboard } from './console-clipboard-sync'
import { consoleQualitySettings, type ConsoleQuality } from './console-quality'
import { attachConsoleSound } from './console-sound'
import { consoleTextChords } from './console-text'
import { watchConsoleTraffic } from './console-traffic'
import { watchFirstPicture } from './first-picture'
import { hideTouchCursorOutside } from './touch-cursor'
import type { ConsoleChord } from './console-keys'
import type { ConsoleScreenProps } from './console-screen-props'

const socketClosed = 3

/**
 * noVNC copies between the browser's and the guest's clipboard by itself in Chromium only, and then reports no received
 * text. `syncConsoleClipboard` does it in every browser. noVNC has no option for that, so this gives it the answer of a
 * browser that does not allow it.
 */
const turnOffClipboardSync = (rfb: RFB) => {
  const { _asyncClipboard: sync } = rfb as unknown as { _asyncClipboard?: { _isAvailable: boolean | null } }
  if (sync) sync._isAvailable = false
}

const setQuality = (rfb: RFB, quality: ConsoleQuality) => {
  const { compressionLevel, qualityLevel } = consoleQualitySettings[quality]
  rfb.compressionLevel = compressionLevel
  rfb.qualityLevel = qualityLevel
}

const press = (rfb: RFB, chord: ConsoleChord) => {
  for (const { keysym, code } of chord) rfb.sendKey(keysym, code, true)
  for (const { keysym, code } of [...chord].reverse()) rfb.sendKey(keysym, code, false)
}

/**
 * The noVNC screen. It is the only module that imports noVNC, and `console-screens` loads it client-side only, so the
 * library never reaches the server bundle.
 */
const ConsoleScreen = ({
  handle,
  url,
  viewOnly,
  scaling,
  quality,
  syncClipboard,
  signIn,
  sound,
  onConnected,
  onPainted,
  onClosed,
  onTaken,
  onClipboard,
  onSoundAvailable
}: ConsoleScreenProps) => {
  const target = useRef<HTMLDivElement>(null)
  const client = useRef<RFB | null>(null)
  const traffic = useRef<ReturnType<typeof watchConsoleTraffic> | null>(null)
  const clipboards = useRef<ReturnType<typeof syncConsoleClipboard> | null>(null)
  const audio = useRef<ReturnType<typeof attachConsoleSound> | null>(null)
  const callbacks = useRef({ signIn, onConnected, onPainted, onClosed, onTaken, onClipboard, onSoundAvailable })
  const options = useRef({ viewOnly, scaling, quality, syncClipboard, sound })

  useEffect(() => {
    callbacks.current = { signIn, onConnected, onPainted, onClosed, onTaken, onClipboard, onSoundAvailable }
    options.current = { viewOnly, scaling, quality, syncClipboard, sound }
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

    const show = (socket: WebSocket) => {
      // Before noVNC's own listener, which removes the canvas and the focus with it.
      let focused = false
      let picture: HeldPicture | null = null
      socket.addEventListener('close', () => {
        focused = element.contains(document.activeElement)
        picture = holdPicture(element.querySelector('canvas'), element)
      })
      const watched = watchConsoleTraffic(
        socket,
        () => consoleQualitySettings[options.current.quality].updatesPerSecond
      )
      traffic.current = watched
      const rfb = new RFB(element, socket, { shared: true })
      client.current = rfb
      turnOffClipboardSync(rfb)
      const synced = syncConsoleClipboard({
        element,
        enabled: () => options.current.syncClipboard && !options.current.viewOnly,
        paste: text => rfb.clipboardPasteFrom(text),
        sendKey: ({ keysym, code }, down) => rfb.sendKey(keysym, code, down)
      })
      clipboards.current = synced
      const played = attachConsoleSound(rfb, {
        muted: !options.current.sound,
        onAvailable: () => callbacks.current.onSoundAvailable()
      })
      audio.current = played
      setQuality(rfb, options.current.quality)
      rfb.background = 'rgb(0, 0, 0)'
      rfb.showDotCursor = true
      rfb.viewOnly = options.current.viewOnly
      rfb.scaleViewport = options.current.scaling !== 'native'
      rfb.resizeSession = options.current.scaling === 'resize' && !options.current.viewOnly

      const stopHiding = hideTouchCursorOutside(element)
      let stopLooking: (() => void) | undefined
      const connected = () => {
        if (!live) return
        callbacks.current.onConnected()
        stopLooking = watchFirstPicture(
          () => element.querySelector('canvas'),
          canvas => callbacks.current.onPainted(holdPicture(canvas, element))
        )
      }
      const clipboard = (event: CustomEvent<{ text: string }>) => {
        if (!live) return
        synced.received(event.detail.text)
        callbacks.current.onClipboard(event.detail.text)
      }
      const closed = (event: CloseEvent) => {
        stopLooking?.()
        if (live) callbacks.current.onClosed({ reason: event.reason, focused, picture })
      }
      rfb.addEventListener('connect', connected)
      rfb.addEventListener('clipboard', clipboard)
      socket.addEventListener('close', closed)

      teardown = () => {
        stopLooking?.()
        stopHiding()
        rfb.removeEventListener('connect', connected)
        rfb.removeEventListener('clipboard', clipboard)
        socket.removeEventListener('close', closed)
        client.current = null
        traffic.current = null
        clipboards.current = null
        audio.current = null
        played.stop()
        watched.stop()
        synced.stop()
        // noVNC logs an error when asked to disconnect a connection that already ended.
        if (socket.readyState !== socketClosed) rfb.disconnect()
      }
    }

    const start = () => {
      const socket = new WebSocket(url)
      const { signIn: signInOver } = callbacks.current
      if (!signInOver) {
        show(socket)
        return
      }
      socket.binaryType = 'arraybuffer'
      const closed = ({ reason }: { reason: string }) => {
        teardown?.()
        if (live) callbacks.current.onClosed({ reason, focused: false, picture: null })
      }
      const stop = signInOver(socket, {
        // noVNC takes the open socket within this call, before the server's first message comes.
        ready: () => {
          socket.removeEventListener('close', closed)
          show(socket)
        },
        failed: () => closed({ reason: 'protocol_error' })
      })
      socket.addEventListener('close', closed)
      teardown = () => {
        stop()
        socket.removeEventListener('close', closed)
        socket.close()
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

  useEffect(() => {
    if (client.current) setQuality(client.current, quality)
  }, [quality])

  useEffect(() => audio.current?.setMuted(!sound), [sound])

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
      pasteClipboard: text => {
        clipboards.current?.given(text)
        client.current?.clipboardPasteFrom(text)
      },
      focus: () => client.current?.focus(),
      guestSize: () => {
        const canvas = target.current?.querySelector('canvas')
        return canvas && canvas.width > 0 && canvas.height > 0 ? { width: canvas.width, height: canvas.height } : null
      },
      traffic: () => traffic.current?.read() ?? null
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

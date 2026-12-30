'use client'

import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
// Importing it defines the element that the screen creates.
import '@devolutions/iron-remote-desktop'
import {
  audioPlayback,
  Backend,
  credentialsCallback,
  displayControl,
  displayUpdates,
  driveReply,
  driveRequestCallback,
  drives,
  gfxH264,
  init,
  keyboardLayout,
  performanceFlags,
  RdpFileTransferProvider
} from '@devolutions/iron-remote-desktop-rdp'
import { useTranslations } from 'next-intl'
import { holdPicture, type HeldPicture } from '@/shared/ui/screen-stage/held-picture'
import { sharedDriveName, sharedFolderOf } from '@/shared/ui/shared-folder/shared-folder'
import { syncConsoleClipboard } from './console-clipboard-sync'
import { watchFirstPicture } from './first-picture'
import { createRdpAudio } from './rdp-audio'
import { catchSessionSocket, clipboardFollows, holdClipboardReads, watchClipboardReads } from './rdp-browser'
import { createRdpClipboard, rdpOfferOf, readClipboard, writeClipboard } from './rdp-clipboard'
import { rdpEndClosure, rdpFailureClosure, type RdpSocketEnd } from './rdp-closure'
import { rdpDesktopSize } from './rdp-desktop-size'
import { createFreezeGuard } from './rdp-freeze-guard'
import { effectFlags, layoutIds } from './rdp-settings'
import { guestChecksSignIn } from './rdp-sign-in-check'
import { createRdpTouchKeyboard } from './rdp-touch-keyboard'
import type { ConsoleScreenProps } from './console-screen-props'
import type { ConsoleClosure, ConsoleScalingMode } from './console-session'
import type { DriveReply } from '@/shared/ui/shared-folder/shared-folder'
import type { UserInteraction } from '@devolutions/iron-remote-desktop'

/** Waits for a window that is being resized to rest before the guest changes its size. */
const resizeAfterMs = 500
/** How long the player may take to notice that its socket closed. */
const closeNoticeMs = 1_000
/** How long the computer may take to hear of a new clipboard. Its own program for that is slower than its keyboard. */
const clipboardSettleMs = 150

/** The component's names for the ways to show the desktop. `resize` fits it until the guest took the new size. */
const componentScale: Record<ConsoleScalingMode, { name: string; value: 1 | 3 }> = {
  fit: { name: 'fit', value: 1 },
  resize: { name: 'fit', value: 1 },
  native: { name: 'real', value: 3 }
}

let loading: Promise<void> | undefined

/** Starts the WebAssembly once for the page. A start that failed is tried again by the next session. */
const load = () => {
  loading ??= init('ERROR').catch((error: unknown) => {
    loading = undefined
    throw error
  })
  return loading
}

/** Off for the page once a picture froze with it, and in Firefox, whose decoder upstream does not test. */
let useH264 = true
const offersH264 = () => useH264 && !/Firefox\//.test(navigator.userAgent)

/** The component throws when its session has just ended by itself. */
const stop = (interaction: UserInteraction) => {
  try {
    interaction.shutdown()
  } catch {
    // There is nothing left to end.
  }
}

type IronRemoteDesktop = HTMLElement & { module?: typeof Backend }

/** The documentation and the package name the object differently. */
const interactionOf = (event: Event) => {
  const { irgUserInteraction, userInteraction } = (event as CustomEvent<Record<string, UserInteraction | undefined>>)
    .detail
  return irgUserInteraction ?? userInteraction
}

/**
 * The Remote Desktop screen. It is the only module that imports IronRDP, and `console-screens` loads it client-side
 * only, so the library never reaches the server bundle.
 */
const RdpScreen = ({
  handle,
  url,
  viewOnly,
  scaling,
  remoteDesktop,
  sound,
  onConnected,
  onPainted,
  onClosed,
  onTaken,
  onLeave,
  onCopiedFiles,
  onSentFiles,
  touchKeyboard
}: ConsoleScreenProps) => {
  const t = useTranslations('remoteScreen.files')
  /** Files are held over the screen. */
  const [dropping, setDropping] = useState(false)
  const target = useRef<HTMLDivElement>(null)
  const component = useRef<IronRemoteDesktop | null>(null)
  const client = useRef<UserInteraction | null>(null)
  const audio = useRef<ReturnType<typeof createRdpAudio> | null>(null)
  const transfer = useRef<RdpFileTransferProvider | null>(null)
  const clipboards = useRef<ReturnType<typeof createRdpClipboard> | null>(null)
  const keyboard = useRef<ReturnType<typeof createRdpTouchKeyboard> | null>(null)
  const callbacks = useRef({
    onConnected,
    onPainted,
    onClosed,
    onTaken,
    onLeave,
    onCopiedFiles,
    onSentFiles,
    remoteDesktop,
    touchKeyboard
  })
  const options = useRef({ viewOnly, scaling, sound })

  useEffect(() => {
    callbacks.current = {
      onConnected,
      onPainted,
      onClosed,
      onTaken,
      onLeave,
      onCopiedFiles,
      onSentFiles,
      remoteDesktop,
      touchKeyboard
    }
    options.current = { viewOnly, scaling, sound }
  })

  const canvasOf = () => component.current?.shadowRoot?.querySelector('canvas') ?? null

  const fitDesktop = () => {
    client.current?.setScale(componentScale[options.current.scaling].value)
  }
  const resizeGuest = () => {
    const element = target.current
    const canvas = canvasOf()
    if (!element || !canvas || !client.current) return
    if (options.current.scaling !== 'resize' || options.current.viewOnly) return
    const size = rdpDesktopSize({ width: element.clientWidth, height: element.clientHeight })
    if (size.width === canvas.width && size.height === canvas.height) return
    client.current.resize(size.width, size.height)
    // A guest that keeps its size would show stretched.
    fitDesktop()
  }

  // A layout effect's cleanup runs while the canvas is still in its place.
  useLayoutEffect(() => {
    const element = target.current
    return () => {
      const picture = element && client.current && holdPicture(canvasOf(), element)
      if (picture) callbacks.current.onTaken(picture)
    }
  }, [])

  useEffect(() => {
    const element = target.current
    if (!element) return
    let live = true
    const cleanups: (() => void)[] = []

    const start = async () => {
      let socket: WebSocket | undefined
      let socketEnd: RdpSocketEnd = null
      let focused = false
      let picture: HeldPicture | null = null
      let ended = false
      let connected = false
      let signInChecked = false

      const end = (closure: ConsoleClosure) => {
        if (!live || ended) return
        ended = true
        client.current = null
        callbacks.current.onClosed({ reason: closure, focused, picture })
      }
      /** Ends the session once the socket's own ending, which can come just after the player's, is known. */
      const endWith = (closureOf: (socket: RdpSocketEnd) => ConsoleClosure) => {
        focused ||= element.contains(document.activeElement)
        window.setTimeout(() => end(closureOf(socketEnd)), 0)
      }
      const fail = (error: unknown) => endWith(closed => rdpFailureClosure(error, closed, connected))

      try {
        const [, canFollow] = await Promise.all([load(), clipboardFollows()])
        if (!live) return

        const desktop: IronRemoteDesktop = document.createElement('iron-remote-desktop')
        component.current = desktop
        const follows = watchClipboardReads()
        const clipboard = createRdpClipboard(Backend, {
          follows,
          onCopied: (content, written) => {
            const text = content.get('text/plain')
            synced.received(typeof text === 'string' ? text : null, written ? null : () => writeClipboard(content))
          }
        })
        clipboards.current = clipboard
        const synced = syncConsoleClipboard({
          element,
          enabled: () => client.current !== null && !options.current.viewOnly,
          paste: text => (follows() ? undefined : clipboard.give(new Map([['text/plain', text]]))),
          offerOf: data =>
            rdpOfferOf(data, {
              giveFiles: (pasted, id) => void giveFiles(pasted, id).catch(() => undefined),
              give: follows() ? null : clipboard.give
            }),
          sendKey: ({ code }, down) => keyboard.current?.sendKey(code, down),
          settleMs: clipboardSettleMs
        })
        cleanups.push(synced.stop)
        // The component reads it when it enters the document.
        desktop.module = clipboard.module
        desktop.setAttribute('flexcenter', 'true')
        desktop.setAttribute('scale', componentScale[options.current.scaling].name)
        desktop.style.cssText = 'display:flex;width:100%;height:100%'
        const allowClipboardReads = canFollow ? undefined : holdClipboardReads()
        if (allowClipboardReads) cleanups.push(allowClipboardReads)
        const ready = new Promise<UserInteraction | undefined>(resolve => {
          desktop.addEventListener('ready', event => resolve(interactionOf(event)), { once: true })
        })
        element.append(desktop)
        const interaction = await ready
        allowClipboardReads?.()
        if (!live) return
        if (!interaction) throw new Error('The Remote Desktop component did not start.')

        const files = new RdpFileTransferProvider()
        files.on('files-available', available => {
          synced.received(null, null)
          callbacks.current.onCopiedFiles(
            available.flatMap((file, index) =>
              file.isDirectory
                ? []
                : {
                    name: file.name,
                    path: file.path ? `${file.path}\\${file.name}` : file.name,
                    bytes: file.size,
                    read: () => files.downloadFile(file, index).completion
                  }
            )
          )
        })
        // Its own types hide the two callbacks that the component replaces.
        interaction.enableFileTransfer(files as unknown as Parameters<typeof interaction.enableFileTransfer>[0])
        transfer.current = files
        cleanups.push(() => files.dispose())
        /** What was given last, so that a second paste of it does not interrupt the first. */
        let givenFiles: string | null = null
        const giveFiles = async (data: DataTransfer, id: string | null) => {
          if (id !== null && id === givenFiles && files.isUploadInProgress()) return
          const given = await files.handleDrop({ dataTransfer: data, preventDefault: () => undefined } as DragEvent)
          if (!live || !client.current || given.length === 0) return
          givenFiles = id
          const count = given.filter(({ isDirectory }) => !isDirectory).length
          callbacks.current.onSentFiles(count, files.uploadFiles(given).completion, id !== null)
        }
        const player = createRdpAudio(!options.current.sound)
        audio.current = player
        cleanups.push(player.close)

        const releaseSocket = catchSessionSocket(url, opened => {
          socket = opened
          const readAnswer = ({ data }: MessageEvent<unknown>) => {
            signInChecked = guestChecksSignIn(data)
          }
          opened.addEventListener('message', readAnswer, { once: true })
          // Before the component's own listener, which hides the picture.
          opened.addEventListener('close', event => {
            socketEnd = { reason: event.reason }
            focused = element.contains(document.activeElement)
            picture = live && client.current ? holdPicture(canvasOf(), element) : null
            window.setTimeout(() => end(rdpFailureClosure(undefined, socketEnd, connected)), closeNoticeMs)
          })
        })
        cleanups.push(releaseSocket, () => socket?.close())

        const h264 = offersH264()
        const { keyboardLayout: layout, effects = 'standard', sharedFolder } = callbacks.current.remoteDesktop ?? {}
        const folder = sharedFolder === undefined ? null : sharedFolderOf(sharedFolder)
        const answerDrive = (reply: DriveReply | null) => {
          if (!reply || !live || ended) return
          try {
            interaction.invokeExtension(driveReply(reply))
          } catch {
            // The session has just ended, and nobody waits for the answer.
          }
        }
        const settings = [
          // The component has defaults of its own for both.
          ...(layout ? [keyboardLayout(layoutIds[layout])] : []),
          ...(effects === 'standard' ? [] : [performanceFlags(effectFlags[effects])]),
          ...(folder
            ? [
                drives([{ deviceId: 1, name: sharedDriveName }]),
                driveRequestCallback(request => void folder.answer(request).then(answerDrive))
              ]
            : [])
        ]
        const connection = await interaction.connect(
          settings
            .reduce((builder, setting) => builder.withExtension(setting), interaction.configBuilder())
            // The orchestrator knows the guest, and the URL is the permission. The component wants both fields filled.
            .withDestination('guest')
            .withAuthToken('session')
            .withProxyAddress(url)
            .withDesktopSize(rdpDesktopSize({ width: element.clientWidth, height: element.clientHeight }))
            .withExtension(
              credentialsCallback(() => {
                const credentials = callbacks.current.remoteDesktop?.credentials()
                if (!live || !credentials) throw new Error('The sign-in is gone.')
                return credentials
              })
            )
            .withExtension(displayControl(true))
            .withExtension(gfxH264(h264))
            .withExtension(audioPlayback(player.message))
            .build()
        )
        connected = true
        releaseSocket()
        if (!live) {
          stop(interaction)
          return
        }
        cleanups.push(() => stop(interaction))
        client.current = interaction
        folder?.connected()
        if (folder) cleanups.push(folder.disconnected)

        const guard = createFreezeGuard({
          refresh: () => {
            interaction.invokeExtension(displayUpdates(false))
            interaction.invokeExtension(displayUpdates(true))
          },
          giveUp: () => {
            // Without H.264 a guest that draws nothing has nothing to draw.
            if (!h264) return
            useH264 = false
            picture = holdPicture(canvasOf(), element)
            end('lost')
          }
        })
        cleanups.push(guard.stop)
        const context = canvasOf()?.getContext('2d')
        if (context) {
          const paint = context.putImageData
          context.putImageData = (...drawn: unknown[]) => {
            guard.painted()
            Reflect.apply(paint, context, drawn)
          }
        }

        let leaving = false
        const keyDown = (event: KeyboardEvent) => {
          leaving = event.ctrlKey && event.altKey && event.key === 'Home'
          if (leaving) {
            event.preventDefault()
            event.stopPropagation()
          } else guard.used()
        }
        const keyUp = (event: KeyboardEvent) => {
          if (!leaving) return
          if (event.key === 'Home') event.stopPropagation()
          // The guest hears of both modifiers going up before the focus moves, or it would hold them down.
          if (event.ctrlKey || event.altKey) return
          leaving = false
          window.setTimeout(() => callbacks.current.onLeave(), 0)
        }
        const listening = new AbortController()
        const listener = { capture: true, signal: listening.signal }
        element.addEventListener('keydown', keyDown, listener)
        element.addEventListener('keyup', keyUp, listener)
        element.addEventListener('pointerdown', guard.used, listener)
        // The wheel turns in the guest, and the component lets the page scroll with it.
        const carriesFiles = ({ dataTransfer }: DragEvent) => dataTransfer?.types.includes('Files') === true
        const dragging = (event: DragEvent) => {
          if (!event.dataTransfer || !carriesFiles(event)) return
          event.preventDefault()
          const takes = !options.current.viewOnly
          event.dataTransfer.dropEffect = takes ? 'copy' : 'none'
          setDropping(takes)
        }
        const drop = (event: DragEvent) => {
          if (!event.dataTransfer || !carriesFiles(event)) return
          event.preventDefault()
          setDropping(false)
          if (options.current.viewOnly) return
          component.current?.focus()
          // A drop that nothing can be read of says nothing, as in a file manager.
          void giveFiles(event.dataTransfer, null).catch(() => undefined)
        }
        element.addEventListener('dragover', dragging, listener)
        element.addEventListener('dragleave', () => setDropping(false), listener)
        element.addEventListener('drop', drop, listener)
        element.addEventListener('wheel', event => event.preventDefault(), { passive: false, signal: listening.signal })
        cleanups.push(() => listening.abort())

        if (desktop.shadowRoot) {
          const touch = createRdpTouchKeyboard({
            root: desktop.shadowRoot,
            setUnicode: on => interaction.setKeyboardUnicodeMode(on),
            onText: text => callbacks.current.touchKeyboard.onText(text),
            onKey: pressed => callbacks.current.touchKeyboard.onKey(pressed),
            onOpen: open => callbacks.current.touchKeyboard.onOpen(open)
          })
          keyboard.current = touch
          cleanups.push(touch.remove)
        }
        interaction.setVisibility(true)
        fitDesktop()
        callbacks.current.onConnected(signInChecked)
        cleanups.push(watchFirstPicture(canvasOf, canvas => callbacks.current.onPainted(holdPicture(canvas, element))))

        let resizing: number | undefined
        const resized = new ResizeObserver(() => {
          fitDesktop()
          window.clearTimeout(resizing)
          resizing = window.setTimeout(resizeGuest, resizeAfterMs)
        })
        resized.observe(element)
        cleanups.push(() => {
          resized.disconnect()
          window.clearTimeout(resizing)
        })

        await connection.run()
        endWith(rdpEndClosure)
      } catch (error) {
        fail(error)
      }
    }

    // A session opens once. Starting after a tick lets a development remount cancel the first attempt unspent.
    const timer = window.setTimeout(() => void start(), 0)
    return () => {
      live = false
      window.clearTimeout(timer)
      client.current = null
      for (const cleanup of cleanups.toReversed()) cleanup()
      audio.current = null
      transfer.current = null
      clipboards.current = null
      setDropping(false)
      keyboard.current = null
      component.current?.remove()
      component.current = null
    }
  }, [url])

  useEffect(() => {
    fitDesktop()
    resizeGuest()
  }, [scaling, viewOnly])

  useEffect(() => audio.current?.setMuted(!sound), [sound])

  useImperativeHandle(
    handle,
    () => ({
      focus: () => component.current?.focus(),
      guestSize: () => {
        const canvas = client.current && canvasOf()
        return canvas && canvas.width > 0 && canvas.height > 0 ? { width: canvas.width, height: canvas.height } : null
      },
      openKeyboard: () => keyboard.current?.open(),
      sendChord: chord => keyboard.current?.sendChord(chord),
      sendText: text => {
        keyboard.current?.sendText(text)
        return ''
      },
      tapKey: tapped => keyboard.current?.sendChord([tapped]),
      sendCtrlAltDel: () => client.current?.ctrlAltDel(),
      sendWindowsKey: () => client.current?.metaKey(),
      sendClipboard: async () => clipboards.current?.give(await readClipboard()),
      offerFiles: async files => {
        if (!client.current || !transfer.current) throw new Error('The session has ended.')
        await transfer.current.uploadFiles(files).completion
      }
    }),
    []
  )

  return (
    <div className='relative size-full'>
      <div
        ref={target}
        data-slot='console-screen'
        className='size-full'
        onKeyDownCapture={() => onPainted(null)}
        onPointerDownCapture={() => onPainted(null)}
      />
      {dropping ? (
        <div
          role='status'
          className='pointer-events-none absolute inset-0 grid place-items-center border-2 border-dashed border-primary/70 bg-background/70 p-6 text-center text-lg font-medium'
        >
          {t('drop')}
        </div>
      ) : null}
    </div>
  )
}

export default RdpScreen

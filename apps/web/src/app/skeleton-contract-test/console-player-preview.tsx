'use client'

import { useState } from 'react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ActionResultError, actionOk } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { ConsolePlayer, type ConsolePlayerProps } from '@/shared/ui/console-player/console-player'
import { ViewerWindow } from '@/shared/ui/device-page/viewer-window'
import type { ConsoleSession } from '@/shared/ui/console-player/console-session'

const previewUrl = 'wss://preview.invalid/console/vm/sessions/preview'

const encoder = new TextEncoder()

/** A guest picture: a gradient with a bright frame, so scaling and cropping are visible. */
const picture = (width: number, height: number) => {
  const pixels = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = x < 4 || y < 4 || x >= width - 4 || y >= height - 4
      const at = (y * width + x) * 4
      pixels[at] = edge ? 255 : Math.round((x / width) * 160) + 40
      pixels[at + 1] = edge ? 255 : Math.round((y / height) * 160) + 40
      pixels[at + 2] = edge ? 255 : 96
    }
  }
  return pixels
}

/** A desktop somebody works on, for the previews that show what becomes of a picture. */
const desktop = (width: number, height: number) => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return picture(width, height)
  const box = (fill: string | CanvasGradient, x: number, y: number, w: number, h: number) => {
    context.fillStyle = fill
    context.fillRect(x, y, w, h)
  }
  const sky = context.createLinearGradient(0, 0, width, height)
  sky.addColorStop(0, 'rgb(28, 52, 92)')
  sky.addColorStop(0.55, 'rgb(74, 98, 140)')
  sky.addColorStop(1, 'rgb(176, 138, 128)')
  box(sky, 0, 0, width, height)
  // An editor, a terminal over it, and a panel with the running programs.
  box('rgb(246, 247, 249)', 60, 46, 430, 380)
  box('rgb(222, 225, 231)', 60, 46, 430, 26)
  box('rgb(234, 236, 240)', 60, 72, 104, 354)
  for (let line = 0; line < 16; line++) {
    box('rgb(150, 156, 168)', 74, 90 + line * 20, 44 + ((line * 29) % 34), 6)
    box(line % 4 === 1 ? 'rgb(64, 104, 190)' : 'rgb(98, 104, 118)', 182, 90 + line * 20, 90 + ((line * 67) % 190), 6)
  }
  box('rgb(24, 27, 34)', 350, 200, 390, 290)
  box('rgb(44, 48, 58)', 350, 200, 390, 26)
  context.font = '13px monospace'
  const lines = [
    '$ make -j4',
    '  CC   src/main.o',
    '  CC   src/net/socket.o',
    '  CC   src/ui/window.o',
    '  LD   build/app',
    '',
    '$ ./build/app --serve',
    'listening on 0.0.0.0:8080',
    'GET /health 200 3ms',
    'GET /health 200 2ms',
    '$ _'
  ]
  for (const [index, line] of lines.entries()) {
    context.fillStyle = line.startsWith('$') ? 'rgb(126, 214, 160)' : 'rgb(206, 211, 222)'
    context.fillText(line, 366, 252 + index * 21)
  }
  box('rgb(18, 22, 30)', 0, height - 36, width, 36)
  for (let icon = 0; icon < 6; icon++)
    box(icon === 2 ? 'rgb(214, 120, 72)' : 'rgb(120, 134, 160)', 16 + icon * 36, height - 27, 18, 18)
  const { data } = context.getImageData(0, 0, width, height)
  return new Uint8Array(data.buffer)
}

const u16 = (value: number) => [(value >> 8) & 255, value & 255]
const u32 = (value: number) => [(value >>> 24) & 255, (value >> 16) & 255, (value >> 8) & 255, value & 255]

/**
 * A WebSocket that plays the guest's side of an RFB 3.8 handshake (security None) and answers update requests with a
 * picture, in the browser, for previews and the Playwright checks. `closeReason` closes it after the first frame.
 */
const closeReasonFor = (state: PreviewState) => {
  if (state === 'drop') return ''
  return state === 'idle' || state === 'revoked' ? state : null
}

class PreviewRfbSocket extends EventTarget {
  static size = { width: 800, height: 600 }
  static closeReason: string | null = null
  static closed = 0
  static paint = picture
  /** How long the guest stays black after it connects, as a machine that boots does. */
  static blackForMs = 0
  static lastDesktopSize: { width: number; height: number } | null = null
  binaryType: BinaryType = 'blob'
  protocol = ''
  readyState = 0
  bufferedAmount = 0
  extensions = ''
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: Event) => void) | null = null
  onclose: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  #stage: 'version' | 'security' | 'init' | 'messages' = 'version'
  #pending: number[] = []
  #encodings: number[] = []

  constructor(readonly url: string) {
    super()
    window.setTimeout(() => {
      this.readyState = 1
      this.#emit('open', new Event('open'))
      this.#write([...encoder.encode('RFB 003.008\n')])
    }, 10)
  }

  send(data: ArrayBufferLike | ArrayBufferView) {
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data)
    this.#pending.push(...bytes)
    this.#drain()
  }

  close(code = 1000, reason = '') {
    if (this.readyState === 3) return
    this.readyState = 3
    PreviewRfbSocket.closed += 1
    this.#emit('close', new CloseEvent('close', { code, reason, wasClean: code === 1000 }))
  }

  #drain() {
    for (;;) {
      const bytes = this.#pending
      if (this.#stage === 'version') {
        if (bytes.length < 12) return
        bytes.splice(0, 12)
        this.#stage = 'security'
        this.#write([1, 1])
      } else if (this.#stage === 'security') {
        if (bytes.length < 1) return
        bytes.splice(0, 1)
        this.#stage = 'init'
        this.#write(u32(0))
      } else if (this.#stage === 'init') {
        if (bytes.length < 1) return
        bytes.splice(0, 1)
        this.#stage = 'messages'
        const { width, height } = PreviewRfbSocket.size
        const name = [...encoder.encode('Preview guest')]
        this.#write([
          ...u16(width),
          ...u16(height),
          32,
          24,
          0,
          1,
          ...u16(255),
          ...u16(255),
          ...u16(255),
          16,
          8,
          0,
          0,
          0,
          0,
          ...u32(name.length),
          ...name
        ])
      } else if (!this.#message()) return
    }
  }

  /** Reads one client message, or returns false when it is incomplete. */
  #message() {
    const bytes = this.#pending
    if (bytes.length === 0) return false
    const view = new DataView(new Uint8Array(bytes).buffer)
    const sizes: Record<number, number | (() => number)> = {
      0: 20,
      2: () => (bytes.length >= 4 ? 4 + 4 * view.getUint16(2) : 99999),
      3: 10,
      4: 8,
      5: 6,
      6: () => (bytes.length >= 8 ? 8 + view.getUint32(4) : 99999),
      150: 10,
      248: () => (bytes.length >= 9 ? 9 + view.getUint32(5) : 99999),
      251: () => (bytes.length >= 8 ? 8 + 16 * view.getUint8(6) : 99999)
    }
    const type = bytes[0]
    const qemuSize = bytes[1] === 0 ? 12 : 10
    const size = type === 255 ? qemuSize : sizes[type]
    const length = typeof size === 'function' ? size() : size
    if (length === undefined || bytes.length < length) return length === undefined ? this.#fail() : false
    const message = bytes.splice(0, length)
    const body = new DataView(new Uint8Array(message).buffer)
    if (type === 2) {
      this.#encodings = Array.from({ length: body.getUint16(2) }, (_value, index) => body.getInt32(4 + index * 4))
    } else if (type === 3) {
      this.#frame()
    } else if (type === 251) {
      const width = body.getUint16(2)
      const height = body.getUint16(4)
      PreviewRfbSocket.lastDesktopSize = { width, height }
      PreviewRfbSocket.size = { width, height }
      this.#resized(width, height)
    }
    return true
  }

  #fail() {
    this.#pending.length = 0
    return false
  }

  #frame() {
    if (frameSent.has(this)) return
    frameSent.add(this)
    const { width, height } = PreviewRfbSocket.size
    // Like QEMU, the first update announces the screen layout, which is what lets the client resize the guest.
    if (PreviewRfbSocket.blackForMs > 0) {
      this.#write(this.#update(width, height, 0, new Uint8Array(width * height * 4)))
      window.setTimeout(() => this.#write(this.#update(width, height, 0)), PreviewRfbSocket.blackForMs)
      return
    }
    this.#write(this.#update(width, height, 0))
    const reason = PreviewRfbSocket.closeReason
    if (reason === null) return
    // A console that drops had been in use for a moment.
    const codes: Record<string, number> = { revoked: 1008, '': 1006 }
    window.setTimeout(() => this.close(codes[reason] ?? 1000, reason), reason === '' ? 2_500 : 300)
  }

  #resized(width: number, height: number) {
    if (this.#encodings.includes(-308)) this.#write(this.#update(width, height, 1))
  }

  /** An update with the ExtendedDesktopSize rectangle, when the client asked for it, and the whole picture. */
  #update(width: number, height: number, reason: number, pixels = PreviewRfbSocket.paint(width, height)) {
    const sized = this.#encodings.includes(-308)
    const screen = [1, 0, 0, 0, ...u32(1), ...u16(0), ...u16(0), ...u16(width), ...u16(height), ...u32(0)]
    const size = sized ? [...u16(reason), ...u16(0), ...u16(width), ...u16(height), ...u32(-308), ...screen] : []
    return [
      0,
      0,
      ...u16(sized ? 2 : 1),
      ...size,
      ...u16(0),
      ...u16(0),
      ...u16(width),
      ...u16(height),
      ...u32(0),
      ...pixels
    ]
  }

  #write(bytes: number[]) {
    window.setTimeout(() => {
      if (this.readyState !== 1) return
      this.#emit('message', new MessageEvent('message', { data: new Uint8Array(bytes).buffer }))
    }, 0)
  }

  #emit(type: 'open' | 'message' | 'close', event: Event) {
    // Listeners first: the console's own were added before noVNC set its handlers, and a browser keeps that order.
    this.dispatchEvent(event)
    const handler = { open: this.onopen, message: this.onmessage, close: this.onclose }[type]
    handler?.call(this, event)
  }
}

const frameSent = new WeakSet<PreviewRfbSocket>()

export type PreviewState =
  | 'connected'
  | 'view-only'
  | 'automation'
  | 'automation-blocked'
  | 'stopped'
  | 'setup'
  | 'idle'
  | 'revoked'
  /** Off until Start, then black for a while before the first picture. */
  | 'boot'
  /** Works for a moment, loses the connection and never gets it back. */
  | 'drop'
  /** The mint is refused. */
  | 'failed'

const session = (state: PreviewState): ConsoleSession => ({
  url: previewUrl,
  capabilities: { control: state !== 'view-only', clipboard: state !== 'view-only' },
  pointer: 'tablet'
})

let installed = false

/** Routes the preview URL to the preview guest and every other URL to the browser's own WebSocket. */
const installPreviewSocket = (state: PreviewState, paint = picture) => {
  PreviewRfbSocket.closeReason = closeReasonFor(state)
  PreviewRfbSocket.blackForMs = state === 'boot' ? 6_000 : 0
  PreviewRfbSocket.paint = paint
  if (installed) return
  installed = true
  window.WebSocket = new Proxy(window.WebSocket, {
    construct: (target, args: [string | URL, (string | string[])?]) =>
      String(args[0]) === previewUrl ? new PreviewRfbSocket(previewUrl) : Reflect.construct(target, args)
  })
}

const later = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms))

const blockFor = (state: PreviewState, started: boolean) => {
  if (state === 'stopped' || (state === 'boot' && !started)) return 'stopped'
  return state === 'setup' ? 'setup-required' : null
}

/** Makes the console session mint of any machine answer with the preview guest, for pages that mint through the BFF. */
export const installConsolePreviewMint = (closes?: 'idle' | 'revoked') => {
  installPreviewSocket(closes ?? 'connected')
  if ((window as { __previewMint?: boolean }).__previewMint) return
  ;(window as { __previewMint?: boolean }).__previewMint = true
  const original = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.endsWith('/console/sessions'))
      return Promise.resolve(Response.json(actionOk(session(closes ?? 'connected'))))
    return original(input, init)
  }
}

/** The console player against an in-browser guest, for browser previews and Playwright. */
export const ConsolePlayerPreview = ({
  state,
  icon = 'windows',
  fullPage = false,
  embedded = false
}: {
  state: PreviewState
  icon?: string
  fullPage?: boolean
  /** The player alone, for a page that provides the room around it. */
  embedded?: boolean
}) => {
  const [power, setPower] = useState<'off' | 'starting' | 'on'>('off')
  const start = () => {
    if (state !== 'boot') return
    setPower('starting')
    window.setTimeout(() => setPower('on'), 1_500)
  }
  const createSession = async () => {
    if (state === 'failed') {
      await later(1_500)
      throw new ActionResultError({
        message: 'The host is not reachable.',
        code: 'conflict',
        status: 409,
        requestId: 'preview'
      })
    }
    installPreviewSocket(state, embedded || state === 'boot' || state === 'drop' ? desktop : picture)
    if (state === 'drop' && PreviewRfbSocket.closed > 0) {
      // The console comes back after a while, and stays.
      PreviewRfbSocket.closeReason = null
      await later(3_000)
    }
    return session(state)
  }
  const props: Partial<ConsolePlayerProps> = {
    block: blockFor(state, power === 'on'),
    blockDetail: state === 'setup' ? 'The machine has no VNC graphics.' : undefined,
    blockActions: {
      stopped: [{ label: 'Start', variant: 'primary', onClick: start, pending: power === 'starting' }],
      'setup-required': [{ label: 'Set up console', variant: 'primary', onClick: () => undefined }]
    },
    automation: {
      active: state === 'automation' || state === 'automation-blocked',
      viewerInput: state === 'automation-blocked' ? 'block' : 'allow'
    },
    automationHref:
      state === 'automation-blocked'
        ? pagePath('/machines/vm/[hostId]/[uuid]/workflows', {
            hostId: 'local',
            uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
          })
        : undefined
  }
  const player = (
    <ConsolePlayer
      createSession={createSession}
      icon={icon}
      machineRunning={state !== 'stopped' && (state !== 'boot' || power === 'on')}
      clipboard={{ state: 'agent-connected', reason: null }}
      capabilities={{ control: state !== 'view-only', clipboard: state !== 'view-only' }}
      keyboardLayout='pl'
      fullPageHref={
        fullPage
          ? undefined
          : pagePath('/viewer/vm/[hostId]/[uuid]', {
              hostId: 'local',
              uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
            })
      }
      {...props}
    />
  )
  return (
    <TooltipProvider>
      {fullPage ? (
        <ViewerWindow
          name='Build server'
          backHref={pagePath('/machines')}
        >
          {player}
        </ViewerWindow>
      ) : (
        <div className={embedded ? 'size-full' : 'mx-auto max-w-5xl p-4'}>{player}</div>
      )}
    </TooltipProvider>
  )
}

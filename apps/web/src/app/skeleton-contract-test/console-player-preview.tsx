'use client'

import { TooltipProvider } from '@/components/ui/tooltip'
import { actionOk } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { ConsolePlayer, type ConsolePlayerProps } from '@/shared/ui/console-player/console-player'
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

const u16 = (value: number) => [(value >> 8) & 255, value & 255]
const u32 = (value: number) => [(value >>> 24) & 255, (value >> 16) & 255, (value >> 8) & 255, value & 255]

/**
 * A WebSocket that plays the guest's side of an RFB 3.8 handshake (security None) and answers update requests with a
 * picture, in the browser, for previews and the Playwright checks. `closeReason` closes it after the first frame.
 */
const closeReasonFor = (state: PreviewState) => (state === 'idle' || state === 'revoked' ? state : null)

class PreviewRfbSocket extends EventTarget {
  static size = { width: 800, height: 600 }
  static closeReason: string | null = null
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
    this.#write(this.#update(width, height, 0))
    if (PreviewRfbSocket.closeReason) {
      const reason = PreviewRfbSocket.closeReason
      window.setTimeout(() => this.close(reason === 'revoked' ? 1008 : 1000, reason), 300)
    }
  }

  #resized(width: number, height: number) {
    if (this.#encodings.includes(-308)) this.#write(this.#update(width, height, 1))
  }

  /** An update with the ExtendedDesktopSize rectangle, when the client asked for it, and the whole picture. */
  #update(width: number, height: number, reason: number) {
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
      ...picture(width, height)
    ]
  }

  #write(bytes: number[]) {
    window.setTimeout(() => {
      if (this.readyState !== 1) return
      this.#emit('message', new MessageEvent('message', { data: new Uint8Array(bytes).buffer }))
    }, 0)
  }

  #emit(type: 'open' | 'message' | 'close', event: Event) {
    const handler = { open: this.onopen, message: this.onmessage, close: this.onclose }[type]
    handler?.call(this, event)
    this.dispatchEvent(event)
  }
}

const frameSent = new WeakSet<PreviewRfbSocket>()

export type PreviewState =
  'connected' | 'view-only' | 'automation' | 'automation-blocked' | 'stopped' | 'setup' | 'idle' | 'revoked'

const session = (state: PreviewState): ConsoleSession => ({
  url: previewUrl,
  capabilities: { control: state !== 'view-only', clipboard: state !== 'view-only' },
  pointer: 'tablet'
})

let installed = false

/** Routes the preview URL to the preview guest and every other URL to the browser's own WebSocket. */
const installPreviewSocket = (state: PreviewState) => {
  PreviewRfbSocket.closeReason = closeReasonFor(state)
  if (installed) return
  installed = true
  window.WebSocket = new Proxy(window.WebSocket, {
    construct: (target, args: [string | URL, (string | string[])?]) =>
      String(args[0]) === previewUrl ? new PreviewRfbSocket(previewUrl) : Reflect.construct(target, args)
  })
}

const blockFor = (state: PreviewState) => {
  if (state === 'stopped') return 'stopped'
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
  fullPage = false,
  embedded = false
}: {
  state: PreviewState
  fullPage?: boolean
  /** The player alone, for a page that provides the room around it. */
  embedded?: boolean
}) => {
  const props: Partial<ConsolePlayerProps> = {
    block: blockFor(state),
    blockDetail: state === 'setup' ? 'The machine has no VNC graphics.' : undefined,
    blockActions: {
      stopped: [{ label: 'Start', variant: 'primary', onClick: () => undefined }],
      'setup-required': [{ label: 'Set up console', variant: 'primary', onClick: () => undefined }]
    },
    automation: {
      active: state === 'automation' || state === 'automation-blocked',
      viewerInput: state === 'automation-blocked' ? 'block' : 'allow'
    }
  }
  let frameClassName = 'mx-auto max-w-5xl p-4'
  if (fullPage) frameClassName = 'h-dvh'
  else if (embedded) frameClassName = 'w-full'
  return (
    <TooltipProvider>
      <div className={frameClassName}>
        <ConsolePlayer
          createSession={() => {
            installPreviewSocket(state)
            return Promise.resolve(session(state))
          }}
          machineRunning={state !== 'stopped'}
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
          fill={fullPage}
          {...props}
        />
      </div>
    </TooltipProvider>
  )
}

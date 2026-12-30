import { createFakeRfbServer, type FakeRfbServer, type FakeRfbServerOptions } from '@rebroid/rfb/testing'
import type { Duplex } from 'node:stream'

export { encodeQemuAudioFromServer, encoding } from '@rebroid/rfb'

type Listener = (event: Event) => void

/**
 * A browser WebSocket backed by `@rebroid/rfb/testing`'s fake server, for the player's tests. The server speaks
 * the guest's side of the RFB handshake; the test closes the socket with a close code and reason as the orchestrator
 * does. Install it with `vi.stubGlobal('WebSocket', FakeConsoleSocket)` after `FakeConsoleSocket.reset(...)`.
 */
export class FakeConsoleSocket extends EventTarget {
  static server: FakeRfbServer
  static instances: FakeConsoleSocket[] = []

  static reset(options: FakeRfbServerOptions = {}) {
    FakeConsoleSocket.server = createFakeRfbServer({ width: 640, height: 480, ...options })
    FakeConsoleSocket.instances = []
    return FakeConsoleSocket.server
  }

  static get last() {
    const socket = FakeConsoleSocket.instances.at(-1)
    if (!socket) throw new Error('No console socket was opened.')
    return socket
  }

  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3

  binaryType: BinaryType = 'blob'
  protocol = ''
  readyState = 0
  bufferedAmount = 0
  extensions = ''
  onopen: Listener | null = null
  onmessage: Listener | null = null
  onerror: Listener | null = null
  readonly sent: Uint8Array[] = []
  readonly #stream: Duplex
  readonly #inbox: ArrayBuffer[] = []
  #onclose: Listener | null = null

  constructor(readonly url: string) {
    super()
    FakeConsoleSocket.instances.push(this)
    this.#stream = FakeConsoleSocket.server.connect()
    this.#stream.on('data', (chunk: Buffer) => {
      this.#inbox.push(new Uint8Array(chunk).buffer)
      this.#deliver()
    })
    setTimeout(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.#emit('open', new Event('open'))
      this.#deliver()
    }, 0)
  }

  get onclose() {
    return this.#onclose
  }

  /** As in a browser, the handler takes its turn among the listeners from when it was first set. */
  set onclose(listener: Listener | null) {
    if (!this.#onclose) this.addEventListener('close', event => this.#onclose?.(event))
    this.#onclose = listener
  }

  send(data: ArrayBufferLike | ArrayBufferView) {
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data)
    this.sent.push(bytes.slice())
    this.#stream.write(Buffer.from(bytes))
  }

  close(code = 1000, reason = '') {
    this.finish(code, reason)
  }

  /** Ends the socket the way the orchestrator does: with a close code and one of the close reasons. */
  serverClose(code: number, reason: string) {
    this.finish(code, reason)
  }

  private finish(code: number, reason: string) {
    if (this.readyState === 3) return
    this.readyState = 3
    this.#stream.destroy()
    this.#emit('close', new CloseEvent('close', { code, reason, wasClean: code === 1000 }))
  }

  /** The server speaks first: what it wrote before the socket opened waits until it does. */
  #deliver() {
    while (this.readyState === 1 && this.#inbox.length > 0) {
      this.#emit('message', new MessageEvent('message', { data: this.#inbox.shift() }))
    }
  }

  #emit(type: 'open' | 'message' | 'close' | 'error', event: Event) {
    const handler = { open: this.onopen, message: this.onmessage, close: null, error: this.onerror }[type]
    handler?.call(this, event)
    this.dispatchEvent(event)
  }
}

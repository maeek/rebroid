import type { RemoteDesktopServerMessage } from '@rebroid/core/contracts/remote-desktop-values'

/** The socket of a session before its screen starts, with the orchestrator's side in the hands of the test. */
export class FakeSignInSocket extends EventTarget {
  readyState = 1
  readonly sent: unknown[] = []

  send(data: string) {
    this.sent.push(JSON.parse(data))
  }

  close() {
    this.readyState = 3
  }

  serverSends(message: RemoteDesktopServerMessage) {
    this.serverSendsRaw(JSON.stringify(message))
  }

  serverSendsRaw(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }

  serverCloses(reason: string) {
    this.readyState = 3
    this.dispatchEvent(new CloseEvent('close', { code: 1000, reason }))
  }
}

export const asWebSocket = (socket: FakeSignInSocket) => socket as unknown as WebSocket

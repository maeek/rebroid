/** What a console received since it opened. */
export type ConsoleTraffic = { bytes: number; updates: number }

const updateRequestType = 3
const updateRequestBytes = 10
const socketOpen = 1

/** Whether this is a client's request for the next change of the picture. The first, whole picture is not one. */
const asksForNextUpdate = (data: unknown): data is Uint8Array<ArrayBuffer> =>
  data instanceof Uint8Array && data.length === updateRequestBytes && data[0] === updateRequestType && data[1] === 1

/**
 * Counts what a console's socket brings and holds the picture to a rate. A VNC server sends the next change only when
 * it is asked, and noVNC asks as soon as it has the last one, so asking later is all it takes. Everything else, such
 * as keys and the pointer, goes out at once.
 */
export const watchConsoleTraffic = (socket: WebSocket, updatesPerSecond: () => number | null) => {
  const traffic: ConsoleTraffic = { bytes: 0, updates: 0 }
  const send = socket.send.bind(socket)
  let timer: number | undefined
  let askedAt = -Infinity

  const ask = (request: Uint8Array<ArrayBuffer>) => {
    askedAt = performance.now()
    if (socket.readyState === socketOpen) send(request)
  }
  socket.send = data => {
    if (!asksForNextUpdate(data)) {
      send(data)
      return
    }
    traffic.updates += 1
    const rate = updatesPerSecond()
    const pause = rate === null ? 0 : askedAt + 1000 / rate - performance.now()
    // noVNC uses the bytes again for its next message.
    const request = data.slice()
    window.clearTimeout(timer)
    if (pause <= 0) ask(request)
    else timer = window.setTimeout(ask, pause, request)
  }
  const received = ({ data }: MessageEvent<ArrayBuffer>) => {
    traffic.bytes += data.byteLength
  }
  socket.addEventListener('message', received)

  return {
    read: (): ConsoleTraffic => ({ ...traffic }),
    stop: () => {
      window.clearTimeout(timer)
      socket.removeEventListener('message', received)
    }
  }
}

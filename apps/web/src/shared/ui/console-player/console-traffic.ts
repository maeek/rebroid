import { updateDelayOf } from '@rebroid/rfb/update-rate'

export type ConsoleTraffic = {
  /** What a console received since it opened. */
  bytes: number
  updates: number
  /** From sending the last picture until it was drawn here and that was known there. Null while nobody knows. */
  delayMs: number | null
}

const updateRequestType = 3
const updateRequestBytes = 10
const fenceType = 248
/** The type, padding, flags and length before what a fence carries. */
const fenceHeaderBytes = 9
const socketOpen = 1

/** Whether this is a client's request for the next change of the picture. The first, whole picture is not one. */
const asksForNextUpdate = (data: unknown): data is Uint8Array<ArrayBuffer> =>
  data instanceof Uint8Array && data.length === updateRequestBytes && data[0] === updateRequestType && data[1] === 1

/** Rebroid sends the updates of most machines without being asked. Then a fence follows each, which noVNC answers. */
const answersFence = (data: unknown): data is Uint8Array<ArrayBuffer> =>
  data instanceof Uint8Array && data[0] === fenceType

/**
 * Counts what a console's socket brings and holds the picture to a rate where noVNC has to ask for each. Such a server
 * sends the next change only when it is asked, and noVNC asks as soon as it has the last one, so asking later is all it
 * takes. Everything else, such as keys and the pointer, goes out at once.
 */
export const watchConsoleTraffic = (socket: WebSocket, updatesPerSecond: () => number | null) => {
  const traffic: ConsoleTraffic = { bytes: 0, updates: 0, delayMs: null }
  const send = socket.send.bind(socket)
  let timer: number | undefined
  let askedAt = -Infinity

  const ask = (request: Uint8Array<ArrayBuffer>) => {
    askedAt = performance.now()
    if (socket.readyState === socketOpen) send(request)
  }
  socket.send = data => {
    if (!asksForNextUpdate(data)) {
      if (answersFence(data)) {
        traffic.updates += 1
        traffic.delayMs = updateDelayOf(data.subarray(fenceHeaderBytes))
      }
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

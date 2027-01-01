import 'server-only'
import type { ActLine } from '@rebroid/core/automation/management/act-contract'

export type Working = Omit<Extract<ActLine, { state: 'working' }>, 'state'>
export type LastLine = Exclude<ActLine, { state: 'working' }>

/** The engine takes a longer silence for a lost connection. */
const beatMs = 8_000

/**
 * Answers with what a step is doing, one JSON line at a time, and with how it ended as the last one. The work runs
 * within the request, so that what it revalidates and logs afterwards is done when the answer ends. It goes on when the
 * engine leaves, because a change that was sent cannot be taken back; `left` tells it that nobody waits any more.
 */
export const streamActLines = (work: (say: (now: Working) => void, left: AbortSignal) => Promise<LastLine>) => {
  const encoder = new TextEncoder()
  let beat: ReturnType<typeof setInterval> | undefined
  let isOpen = true
  const leaving = new AbortController()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let now: Working = {}
      const write = (line: ActLine) => {
        if (isOpen) controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`))
      }
      const say = (next: Working) => {
        now = next
        write({ state: 'working', ...now })
      }
      say({})
      beat = setInterval(() => say(now), beatMs)
      // `start` answers at once: a stream gives out nothing while the promise that it returns is pending.
      void work(say, leaving.signal).then(
        last => {
          clearInterval(beat)
          write(last)
          if (isOpen) controller.close()
        },
        // Whoever gets no last line takes it that the step may have been done.
        (error: unknown) => {
          clearInterval(beat)
          if (isOpen) controller.error(error)
        }
      )
    },
    cancel() {
      isOpen = false
      clearInterval(beat)
      leaving.abort()
    }
  })
  return new Response(stream, {
    // The edge and proxies must not hold lines back.
    headers: { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }
  })
}

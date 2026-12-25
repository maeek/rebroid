import type { SessionSignIn } from '@/shared/ui/console-player/console-screen-props'
import type { FitAddon } from '@xterm/addon-fit'
import type { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'

const frameLimit = 16 * 1024
const inputLimit = 64 * 1024

export type TerminalView = { terminal: Terminal; fit: FitAddon }

/**
 * Pastes text as text. A page can put escape sequences on the clipboard that end the shell's paste mode, and what
 * follows would run at once.
 */
export const pasteText = (terminal: Terminal, text: string) => terminal.paste(text.replaceAll('\u001b', ''))

/**
 * Opens an empty terminal in an element, or nothing when `signal` aborts first. It loads xterm.js on demand. The
 * terminal takes Tab too, so `onLeave` is where Ctrl+Shift+Esc leads.
 */
export const createTerminal = async (
  element: HTMLElement,
  fontSize: number,
  signal: AbortSignal,
  onLeave?: () => void
): Promise<TerminalView | null> => {
  const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')])
  if (signal.aborted) return null
  const style = getComputedStyle(element)
  const terminal = new Terminal({
    cursorBlink: true,
    disableStdin: true,
    scrollback: 2_000,
    screenReaderMode: true,
    fontSize,
    lineHeight: 1.5,
    // The host uses the design system's monospace stack.
    fontFamily: style.fontFamily,
    linkHandler: { activate: () => undefined },
    theme: {
      background: style.backgroundColor,
      foreground: style.color,
      cursor: style.color,
      selectionBackground: style.getPropertyValue('--terminal-selection').trim() || undefined
    }
  })
  // Ctrl+Shift+C and Ctrl+Shift+V copy and paste, as in desktop terminals; plain Ctrl+C stays an interrupt.
  terminal.attachCustomKeyEventHandler(event => {
    if (event.type !== 'keydown' || !event.ctrlKey || !event.shiftKey) return true
    if (event.code === 'KeyC') {
      const text = terminal.getSelection()
      if (text) void navigator.clipboard?.writeText(text).catch(() => undefined)
      return false
    }
    if (event.code === 'Escape' && onLeave) {
      event.preventDefault()
      onLeave()
      return false
    }
    return event.code !== 'KeyV'
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  terminal.open(element)
  // Before the terminal's own listener, which takes the text as it is.
  element.addEventListener(
    'paste',
    event => {
      event.preventDefault()
      event.stopPropagation()
      pasteText(terminal, event.clipboardData?.getData('text/plain') ?? '')
    },
    { capture: true, signal }
  )
  fit.fit()
  return { terminal, fit }
}

/** What a terminal shows right now, for a touch screen, where nothing can be marked. */
export const visibleText = ({ buffer, rows }: Terminal) => {
  const { active } = buffer
  let text = ''
  for (let row = active.viewportY; row < active.viewportY + rows; row += 1) {
    const line = active.getLine(row)
    if (!line) break
    // A long line goes on in the next row.
    if (text && !line.isWrapped) text += '\n'
    text += line.translateToString(!active.getLine(row + 1)?.isWrapped)
  }
  return text.trimEnd()
}

/** How the socket of a terminal ended. */
export type TerminalEnd = {
  code: number
  reason: string
  ready: boolean
  exited: boolean
  /** More was typed or pasted than the connection took. */
  overflowed: boolean
}

/**
 * Joins a terminal and the socket of a shell: binary data both ways, and JSON text for the size, the end of the shell
 * and how much of the output was drawn. With `signIn` it starts once that is done, with the first output. Returns how
 * to stop. The caller closes the socket.
 */
export const connectTerminal = ({
  view: { terminal, fit },
  element,
  socket,
  signIn,
  mapInput = text => text,
  onTooLong,
  onReady,
  onExit,
  onEnd
}: {
  view: TerminalView
  element: HTMLElement
  socket: WebSocket
  signIn?: SessionSignIn
  /** Changes what a person typed before it goes out. */
  mapInput?: (text: string) => string
  /** More came at once than the connection takes, and none of it was sent. Without a handler the socket closes. */
  onTooLong?: () => void
  onReady: () => void
  onExit?: (code: number | null) => void
  onEnd: (end: TerminalEnd) => void
}) => {
  let live = true
  let ready = false
  let exited = false
  let overflowed = false
  socket.binaryType = 'arraybuffer'

  const send = (data: object) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data))
  }
  const sendResize = ({ cols, rows }: { cols: number; rows: number }) => {
    // A sign-in comes first, and the shell then starts in the right size.
    if (ready || signIn) send({ type: 'resize', cols: Math.min(500, Math.max(2, cols)), rows: Math.min(300, rows) })
  }
  const sendInput = (bytes: Uint8Array<ArrayBuffer>) => {
    if (!ready || socket.readyState !== WebSocket.OPEN) return
    if (socket.bufferedAmount + bytes.length > inputLimit) {
      if (onTooLong) {
        onTooLong()
        return
      }
      overflowed = true
      socket.close()
      return
    }
    for (let offset = 0; offset < bytes.length; offset += frameLimit) {
      socket.send(bytes.subarray(offset, offset + frameLimit))
    }
  }
  const begin = () => {
    ready = true
    terminal.options.disableStdin = false
    sendResize(terminal)
    onReady()
  }
  const receive = ({ data }: MessageEvent<unknown>) => {
    if (!live) return
    if (data instanceof ArrayBuffer) {
      terminal.write(new Uint8Array(data), () => {
        if (data.byteLength > 0) send({ type: 'ack', bytes: data.byteLength })
      })
      return
    }
    if (typeof data !== 'string') return
    let event: { type: 'ready' } | { type: 'exit'; code: number | null }
    try {
      event = JSON.parse(data) as typeof event
    } catch {
      socket.close()
      return
    }
    if (event.type === 'ready') begin()
    else if (event.type === 'exit') {
      exited = true
      onExit?.(event.code)
    }
  }
  const end = (code: number, reason: string) => {
    if (!live) return
    stop()
    terminal.options.disableStdin = true
    onEnd({ code, reason, ready, exited, overflowed })
  }
  const sendFirstSize = () => {
    if (signIn) sendResize(terminal)
  }
  const closed = ({ code, reason }: CloseEvent) => end(code, reason)

  const encoder = new TextEncoder()
  const listening = [
    terminal.onData(data => sendInput(encoder.encode(mapInput(data)))),
    terminal.onBinary(data => sendInput(Uint8Array.from(data, char => char.charCodeAt(0)))),
    terminal.onResize(sendResize)
  ]
  const observer = new ResizeObserver(() => fit.fit())
  observer.observe(element)
  const listen = () => socket.addEventListener('message', receive)
  const stopSignIn = signIn?.(socket, {
    // The message that ended the sign-in does not reach a listener that is added while it is handled.
    ready: () => {
      listen()
      begin()
    },
    failed: () => {
      socket.close()
      end(1002, 'protocol_error')
    }
  })
  if (!signIn) listen()
  socket.addEventListener('open', sendFirstSize)
  socket.addEventListener('close', closed)

  const stop = () => {
    live = false
    stopSignIn?.()
    observer.disconnect()
    socket.removeEventListener('message', receive)
    socket.removeEventListener('open', sendFirstSize)
    socket.removeEventListener('close', closed)
    for (const listener of listening) listener.dispose()
  }
  return stop
}

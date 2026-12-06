const replies = new EventTarget()

export const receiveClipboardText = (sessionId: string, text: string) => {
  replies.dispatchEvent(new CustomEvent(sessionId, { detail: text }))
}

export async function requestClipboard(
  sessionId: string,
  body: { action: 'read' | 'copy' } | { action: 'write' | 'paste'; text: string },
  signal: AbortSignal,
  prefix = ''
) {
  const response = await fetch(`${prefix}/rebroid/display/public/sessions/${encodeURIComponent(sessionId)}/clipboard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal
  })
  if (!response.ok) throw new Error('The device clipboard is unavailable. Check the viewer connection and try again.')
  const result: unknown = await response.json()
  if (
    !result ||
    typeof result !== 'object' ||
    !('ok' in result) ||
    result.ok !== true ||
    !('executed' in result) ||
    result.executed !== true
  )
    throw new Error('The device did not confirm the clipboard request.')
}

async function readClipboard(sessionId: string, action: 'read' | 'copy', signal: AbortSignal, prefix = '') {
  signal.throwIfAborted()
  const listeners = new AbortController()
  try {
    // The device response can arrive on the media channel before the HTTP acknowledgment.
    const reply = new Promise<string>((resolve, reject) => {
      replies.addEventListener(sessionId, event => resolve((event as CustomEvent<string>).detail), {
        once: true,
        signal: listeners.signal
      })
      signal.addEventListener(
        'abort',
        () => reject(new Error('No clipboard text received. Copy text on Android and try again.')),
        { once: true, signal: listeners.signal }
      )
    })
    const [received] = await Promise.all([reply, requestClipboard(sessionId, { action }, signal, prefix)])
    return received
  } finally {
    listeners.abort()
  }
}

export async function transferClipboard(sessionId: string, signal: AbortSignal, text?: string, prefix = '') {
  if (text !== undefined) await requestClipboard(sessionId, { action: 'write', text }, signal, prefix)
  const received = await readClipboard(sessionId, 'read', signal, prefix)
  if (text !== undefined && text !== received)
    throw new Error('The device returned different clipboard text. Read it again before retrying.')
  return received
}

export async function copyDeviceSelection(sessionId: string, signal: AbortSignal, prefix: string) {
  const text = readClipboard(sessionId, 'copy', signal, prefix)
  if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
    // Register the browser write during the key gesture, before Android has returned its selection.
    const content = text.then(value => new Blob([value], { type: 'text/plain' }))
    await Promise.all([content, navigator.clipboard.write([new ClipboardItem({ 'text/plain': content })])])
  } else {
    const value = await text
    await navigator.clipboard.writeText(value)
  }
}

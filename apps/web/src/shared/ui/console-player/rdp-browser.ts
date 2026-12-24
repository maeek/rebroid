/**
 * What the IronRDP web component leaves to the browser and offers no option for. Each function changes a global only
 * while the component starts, and puts it back.
 */

/**
 * Hands over the socket that the component opens for a session, because the component does not say why it closed.
 * Returns how to stop waiting for it.
 */
export const catchSessionSocket = (url: string, onSocket: (socket: WebSocket) => void) => {
  const original = globalThis.WebSocket
  const release = () => {
    if (globalThis.WebSocket === watched) globalThis.WebSocket = original
  }
  const watched = new Proxy(original, {
    construct: (target, args: ConstructorParameters<typeof WebSocket>) => {
      const socket = new target(...args)
      if (new URL(args[0]).href === new URL(url).href) {
        release()
        onSocket(socket)
      }
      return socket
    }
  })
  globalThis.WebSocket = watched
  return release
}

/** Whether the component can keep both clipboards the same by itself. Firefox and Safari ask the person for every read. */
export const clipboardFollows = async () => {
  if (!navigator.clipboard?.read) return false
  try {
    const { state } = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName })
    return state !== 'denied'
  } catch {
    return false
  }
}

/**
 * Refuses reads of the clipboard while the component starts. It tries one to learn what the browser allows, and in
 * Firefox that would show a Paste button and hold the connection up until the person answers it.
 */
export const holdClipboardReads = () => {
  const { clipboard } = navigator
  if (!clipboard?.read) return () => undefined
  Object.defineProperty(clipboard, 'read', {
    configurable: true,
    value: () => Promise.reject(new DOMException('', 'NotAllowedError'))
  })
  return () => {
    Reflect.deleteProperty(clipboard, 'read')
  }
}

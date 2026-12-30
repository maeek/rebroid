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

/**
 * What the browser says about reading its clipboard without a paste: `granted`, `prompt` while it would ask once, else
 * `denied`. Firefox and Safari ask the person for every read, and nobody can read it over plain HTTP.
 */
const clipboardPermission = async () => {
  if (!navigator.clipboard?.read) return null
  try {
    return await navigator.permissions.query({ name: 'clipboard-read' as PermissionName })
  } catch {
    return null
  }
}

/** Whether the component can keep both clipboards the same by itself, at least once the person allows it. */
export const clipboardFollows = async () => ((await clipboardPermission())?.state ?? 'denied') !== 'denied'

/** Follows whether the page may read the clipboard right now. */
export const watchClipboardReads = () => {
  let permission: PermissionStatus | null = null
  void clipboardPermission().then(found => {
    permission = found
  })
  return () => permission?.state === 'granted'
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

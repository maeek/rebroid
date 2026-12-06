export const keyboardCaptureMessageType = 'rebroid-viewer-keyboard-capture'
export const keyboardEventMessageType = 'rebroid-viewer-keyboard-event'
export const viewerControlCommandEventType = 'rebroid-viewer-control-command'
export const viewerControlMessageType = 'rebroid-viewer-control-event'
export const viewerControlResultMessageType = 'rebroid-viewer-control-result'

export type ViewerControlCommandEventDetail = {
  command?: string
  surfaceId?: string
  onResult?: (error?: string) => void
}

type ViewerKeyboardRelayOptions = {
  getTargetOrigin: () => string
  getTargetWindow: () => Window | null | undefined
  frame?: HTMLIFrameElement | null
  onPasteText?: (text: string) => void
  onCopySelection?: () => void
  isEnabled: () => boolean
}

const isLocalControl = (target: EventTarget | null, key: string) => {
  const element = target as Element | null
  if (typeof element?.closest !== 'function') return false
  if (element.closest('input, select, textarea, [contenteditable=true], [role=textbox], [role=dialog], [role=menu]'))
    return true
  return Boolean(
    element.closest('button, a[href]') &&
    ['Enter', ' ', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)
  )
}

const viewerKeyboardEventMessage = (event: KeyboardEvent) => ({
  type: keyboardEventMessageType,
  eventType: event.type,
  key: event.key,
  code: event.code,
  location: event.location,
  repeat: event.repeat,
  altKey: event.altKey && !event.getModifierState('AltGraph'),
  ctrlKey: event.ctrlKey && !event.getModifierState('AltGraph'),
  metaKey: event.metaKey,
  shiftKey: event.shiftKey,
  capsLock: event.getModifierState('CapsLock'),
  numLock: event.getModifierState('NumLock'),
  scrollLock: event.getModifierState('ScrollLock')
})

function forwardWorkspaceShortcut(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    event.shiftKey ||
    !(event.metaKey || event.ctrlKey) ||
    event.key.toLowerCase() !== 'k'
  )
    return
  const request = new CustomEvent('rebroid-open-workspace-search', {
    cancelable: true,
    detail: event.repeat
  })
  if (!window.dispatchEvent(request)) {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
}

/** Keyboard events from a focused media document do not bubble through its iframe. */
export function listenForViewerWorkspaceSearch(frame: HTMLIFrameElement | null) {
  let source: Window | null
  const bind = () => {
    source?.removeEventListener('keydown', forwardWorkspaceShortcut, true)
    source = frame?.contentDocument ? frame.contentWindow : null
    source?.addEventListener('keydown', forwardWorkspaceShortcut, true)
  }
  bind()
  frame?.addEventListener('load', bind)
  return () => {
    source?.removeEventListener('keydown', forwardWorkspaceShortcut, true)
    frame?.removeEventListener('load', bind)
  }
}

export const addViewerKeyboardRelay = ({
  getTargetOrigin,
  getTargetWindow,
  isEnabled,
  frame,
  onPasteText,
  onCopySelection
}: ViewerKeyboardRelayOptions) => {
  const pressed = new Map<
    string,
    { target: Window; origin: string; message: ReturnType<typeof viewerKeyboardEventMessage> }
  >()
  const relayKeyboardEvent = (event: KeyboardEvent) => {
    if (event.type === 'keydown') forwardWorkspaceShortcut(event)
    if (event.defaultPrevented) return
    const key = event.code || event.key
    const held = pressed.get(key)
    if (event.type === 'keyup') {
      if (!held) return
      pressed.delete(key)
      if (held.target === getTargetWindow()) held.target.postMessage(viewerKeyboardEventMessage(event), held.origin)
    } else {
      if (
        !isEnabled() ||
        event.defaultPrevented ||
        event.isComposing ||
        event.key === 'Dead' ||
        (onPasteText && (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'v') ||
        isLocalControl(event.target, event.key)
      )
        return
      if (
        onCopySelection &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'c'
      ) {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) onCopySelection()
        return
      }
      const target = getTargetWindow()
      if (!target) return
      const origin = getTargetOrigin()
      const message = viewerKeyboardEventMessage(event)
      pressed.set(key, { target, origin, message })
      target.postMessage(message, origin)
    }

    if (!isLocalControl(event.target, event.key)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  const release = () => {
    const mountedTarget = getTargetWindow()
    for (const { target, origin, message } of pressed.values()) {
      if (target === mountedTarget) target.postMessage({ ...message, eventType: 'keyup', repeat: false }, origin)
    }
    pressed.clear()
  }
  const paste = (event: ClipboardEvent) => {
    if (!onPasteText || !isEnabled() || event.defaultPrevented || isLocalControl(event.target, 'Paste')) return
    const text = event.clipboardData?.getData('text/plain')
    if (!text) return
    event.preventDefault()
    onPasteText(text)
  }
  const listen = (source: Window) => {
    source.addEventListener('paste', paste, true)
    source.addEventListener('keydown', relayKeyboardEvent, true)
    source.addEventListener('keyup', relayKeyboardEvent, true)
    source.addEventListener('blur', release)
    return () => {
      source.removeEventListener('paste', paste, true)
      source.removeEventListener('keydown', relayKeyboardEvent, true)
      source.removeEventListener('keyup', relayKeyboardEvent, true)
      source.removeEventListener('blur', release)
    }
  }
  const stopParent = listen(window)
  let stopFrame: (() => void) | undefined
  const bindFrame = () => {
    stopFrame?.()
    // Events in the focused media document do not bubble through the iframe element.
    if (frame?.contentDocument && frame.contentWindow) stopFrame = listen(frame.contentWindow)
  }
  bindFrame()
  frame?.addEventListener('load', bindFrame)
  return () => {
    stopParent()
    stopFrame?.()
    frame?.removeEventListener('load', bindFrame)
    release()
  }
}

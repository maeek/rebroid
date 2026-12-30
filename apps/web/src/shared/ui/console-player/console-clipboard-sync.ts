import { controlKey, shiftKey, type ConsoleKey } from './console-keys'

/** The start of the `id` of an offer that is no text. */
export const filesPrefix = 'files:'

/** Something for the guest's clipboard. */
export type ClipboardOffer = {
  /** The same for the same content. Of a text it is the text itself, with plain line ends. */
  id: string
  /** The keys of the paste wait until a promise settles. */
  give: () => void | Promise<unknown>
}

type SyncedConsole = {
  /** The element around the console's canvas. */
  element: HTMLElement
  /** Whether the clipboards are kept the same right now. */
  enabled: () => boolean
  /** Gives the guest a new clipboard text. */
  paste: (text: string) => void | Promise<unknown>
  /** Picks what the guest gets of a paste, for a guest that takes more than text. Null gives it nothing. */
  offerOf?: (data: DataTransfer) => ClipboardOffer | null
  sendKey: (key: ConsoleKey, down: boolean) => void
  /** How long the keys wait after the guest was given something, because it hears of that on another way. */
  settleMs?: number
}

/** How long the browser may take to hand over its clipboard after the keys for it. */
const pasteEventMs = 150

const isApple = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform)

const insertKey: ConsoleKey = { keysym: 0xff63, code: 'Insert' }
const controlKeys = [controlKey, { keysym: 0xffe4, code: 'ControlRight' }] as const
const shiftKeys = [shiftKey, { keysym: 0xffe2, code: 'ShiftRight' }] as const
/** Command on an Apple keyboard, as noVNC sends it. */
const commandKeys = [
  { keysym: 0xffe9, code: 'MetaLeft' },
  { keysym: 0xffeb, code: 'MetaRight' }
] as const

/** Windows ends lines its own way, which would make the same text look like another one. */
export const plainLines = (text: string) => text.replace(/\r\n/g, '\n')

const writerOf = (text: string | null) => {
  if (!text) return null
  return async () => navigator.clipboard?.writeText(text)
}

const clipboardLetter = (event: KeyboardEvent) => {
  if (event.altKey || event.getModifierState('AltGraph')) return null
  // Command stands for Ctrl. Its other shortcuts stay the guest's.
  const accelerated = isApple() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  const letter = event.key.toLowerCase()
  return accelerated && /^[cvx]$/.test(letter) ? letter : null
}

/** Whether the browser may read its clipboard without a paste. Only Chromium can say so; the others ask each time. */
const readsFreely = async () => {
  try {
    const { state } = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName })
    return state !== 'denied' && typeof navigator.clipboard?.readText === 'function'
  } catch {
    return false
  }
}

/**
 * Keeps the browser's and the guest's clipboard the same while a person works in the console.
 *
 * To the guest: a paste shortcut first hands over what the browser has, then goes on to the guest. This works in every
 * browser and asks nothing. Chromium also hands it over when the screen gets the focus, for a paste from a menu.
 * To the browser: text the guest copied is written at once, or, where the browser wants a click or key for that, with
 * the next one.
 */
export const syncConsoleClipboard = ({ element, enabled, paste, offerOf, sendKey, settleMs = 50 }: SyncedConsole) => {
  const listening = new AbortController()
  const { signal } = listening
  /** What both sides had last. The same again would only replace something richer the guest copied since. */
  let shared: string | null = null
  /** The guest copied something, and the person has not left it since. What the browser has is then older. */
  let guestIsNewer = false
  /** Writes what the browser did not take from the guest yet. */
  let waiting: (() => Promise<void>) | null = null
  let timer: number | undefined
  let cancelPaste: (() => void) | undefined
  /** The codes of the modifiers the person holds, which noVNC has pressed in the guest. */
  const held = new Set<string>()
  const heldOf = (keys: readonly ConsoleKey[]) => keys.find(key => held.has(key.code))

  const textOffer = (text: string): ClipboardOffer | null => {
    const id = plainLines(text)
    return id ? { id, give: () => paste(id) } : null
  }

  /** Gives the guest something new. False when there was nothing new to give. */
  const handOver = (offer: ClipboardOffer | null) => {
    if (!offer || guestIsNewer || offer.id === shared) return false
    shared = offer.id
    waiting = null
    const given = offer.give()
    if (!given) return true
    return given.then(
      () => true,
      () => {
        if (shared === offer.id) shared = null
        return false
      }
    )
  }

  const takeOver = (write: () => Promise<void>) => {
    waiting = write
    write().then(
      () => {
        if (waiting === write) waiting = null
      },
      () => undefined
    )
  }

  /**
   * Presses a shortcut whole, whatever noVNC has sent of it, and leaves the modifiers as the person holds them. Command
   * goes up only under Ctrl: pressed and released alone, it would open a menu in the guest.
   */
  const pressShortcut = (key: ConsoleKey, modifiers: readonly (readonly ConsoleKey[])[]) => {
    const pressed = modifiers.map(keys => heldOf(keys) ?? keys[0])
    const command = heldOf(commandKeys)
    for (const modifier of pressed) sendKey(modifier, true)
    if (command) sendKey(command, false)
    sendKey(key, true)
    sendKey(key, false)
    if (command) sendKey(command, true)
    for (const modifier of pressed) if (!held.has(modifier.code)) sendKey(modifier, false)
  }

  const pasteShortcut = (press: () => void) => {
    cancelPaste?.()
    const waits = new AbortController()
    let pressed = false
    const finish = (sent: boolean) => {
      if (pressed) return
      pressed = true
      waits.abort()
      window.clearTimeout(timer)
      cancelPaste = undefined
      if (signal.aborted) return
      if (sent) timer = window.setTimeout(press, settleMs)
      else press()
    }
    cancelPaste = () => finish(false)
    timer = window.setTimeout(finish, pasteEventMs, false)
    document.addEventListener(
      'paste',
      event => {
        event.preventDefault()
        event.stopPropagation()
        window.clearTimeout(timer)
        const data = event.clipboardData
        const offer = offerOf && data ? offerOf(data) : textOffer(data?.getData('text/plain') ?? '')
        const sent = handOver(offer)
        if (typeof sent === 'boolean') finish(sent)
        else void sent.then(finish)
      },
      { capture: true, signal: waits.signal }
    )
  }

  const follow = (event: KeyboardEvent) => {
    if (!event.ctrlKey) for (const { code } of controlKeys) held.delete(code)
    if (!event.shiftKey) for (const { code } of shiftKeys) held.delete(code)
    if (!event.metaKey) for (const { code } of commandKeys) held.delete(code)
    if (!/^(Control|Shift|Meta)/.test(event.code)) return
    if (event.type === 'keydown') held.add(event.code)
    else held.delete(event.code)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    follow(event)
    if (!enabled()) return
    if (waiting !== null) takeOver(waiting)
    const letter = clipboardLetter(event)
    const inserts = event.code === 'Insert' && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
    const pastes = letter === 'v' || inserts
    // Without Command, the other two mean the same to the guest and go to it as they are.
    if (!pastes && !(letter && event.metaKey)) return
    const key = inserts ? insertKey : { keysym: event.key.charCodeAt(0), code: event.code }
    const modifiers = [...(inserts ? [] : [controlKeys]), ...(event.shiftKey ? [shiftKeys] : [])]
    // noVNC would send the key now and keep the browser from pasting.
    event.stopPropagation()
    if (pastes && !event.repeat) {
      pasteShortcut(() => pressShortcut(key, modifiers))
      return
    }
    event.preventDefault()
    pressShortcut(key, modifiers)
  }

  const onFocus = async () => {
    if (!enabled() || !(await readsFreely())) return
    try {
      const text = await navigator.clipboard.readText()
      if (!signal.aborted && enabled() && element.contains(document.activeElement)) await handOver(textOffer(text))
    } catch {
      // The person said no, or left the page.
    }
  }

  element.addEventListener('keydown', onKeyDown, { capture: true, signal })
  element.addEventListener('keyup', follow, { capture: true, signal })
  element.addEventListener('focusin', () => void onFocus(), { signal })
  element.addEventListener(
    'pointerdown',
    () => {
      if (waiting !== null && enabled()) takeOver(waiting)
    },
    { capture: true, signal }
  )
  /** Elsewhere a person can copy the same files after something else, and nothing here hears of that. */
  const leave = () => {
    guestIsNewer = false
    if (shared?.startsWith(filesPrefix)) shared = null
  }
  element.addEventListener('focusout', leave, { signal })
  // What a person copies elsewhere is newer than what waits here.
  window.addEventListener(
    'blur',
    () => {
      waiting = null
      leave()
      held.clear()
    },
    { signal }
  )

  return {
    /**
     * The guest copied something: its text, or null where it has none. `write` puts it on the browser's clipboard, and
     * runs again with the next click or key where the browser refuses.
     */
    received: (text: string | null, write: (() => Promise<void>) | null = writerOf(text)) => {
      shared = text === null ? null : plainLines(text)
      waiting = null
      if (!enabled() || !document.hasFocus() || !element.contains(document.activeElement)) return
      guestIsNewer = true
      if (write) takeOver(write)
    },
    /** The person gave the guest this text by hand. */
    given: (text: string) => {
      shared = plainLines(text)
      guestIsNewer = false
    },
    stop: () => {
      listening.abort()
      window.clearTimeout(timer)
    }
  }
}

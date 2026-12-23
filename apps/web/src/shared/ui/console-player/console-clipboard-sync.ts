import { controlKey, shiftKey, type ConsoleKey } from './console-keys'

type SyncedConsole = {
  /** The element around the console's canvas. */
  element: HTMLElement
  /** Whether the clipboards are kept the same right now. */
  enabled: () => boolean
  /** Gives the guest a new clipboard text. */
  paste: (text: string) => void
  sendKey: (key: ConsoleKey, down: boolean) => void
}

/** How long the browser may take to hand over its clipboard after the keys for it. */
const pasteEventMs = 150
/** The guest hears of the new text on another way than the keys, so the keys wait a moment for it. */
const settleMs = 50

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
const plainLines = (text: string) => text.replace(/\r\n/g, '\n')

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
export const syncConsoleClipboard = ({ element, enabled, paste, sendKey }: SyncedConsole) => {
  const listening = new AbortController()
  const { signal } = listening
  /** The text both sides had last. The same text again would only replace something richer the guest copied since. */
  let shared: string | null = null
  /** Text of the guest the browser did not take yet. */
  let waiting: string | null = null
  let timer: number | undefined
  let cancelPaste: (() => void) | undefined
  /** The codes of the modifiers the person holds, which noVNC has pressed in the guest. */
  const held = new Set<string>()
  const heldOf = (keys: readonly ConsoleKey[]) => keys.find(key => held.has(key.code))

  const handOver = (text: string) => {
    const given = plainLines(text)
    if (!given || given === shared) return false
    shared = given
    waiting = null
    paste(given)
    return true
  }

  const takeOver = (text: string) => {
    waiting = text
    navigator.clipboard?.writeText(text).then(
      () => {
        if (waiting === text) waiting = null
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
    const finish = (sent: boolean) => {
      waits.abort()
      window.clearTimeout(timer)
      cancelPaste = undefined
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
        finish(handOver(event.clipboardData?.getData('text/plain') ?? ''))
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
      if (!signal.aborted && enabled() && element.contains(document.activeElement)) handOver(text)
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
  // What a person copies elsewhere is newer than what waits here.
  window.addEventListener(
    'blur',
    () => {
      waiting = null
      held.clear()
    },
    { signal }
  )

  return {
    /** The guest copied text. */
    received: (text: string) => {
      shared = plainLines(text)
      if (text && enabled() && document.hasFocus() && element.contains(document.activeElement)) takeOver(text)
    },
    /** The person gave the guest this text by hand. */
    given: (text: string) => {
      shared = plainLines(text)
    },
    stop: () => {
      listening.abort()
      window.clearTimeout(timer)
    }
  }
}

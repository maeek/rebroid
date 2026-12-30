import type { ConsoleChord, ConsoleKey } from './console-keys'

/** The keys a phone's keyboard has besides characters. */
export const touchKeysyms: Partial<Record<string, number>> = {
  Backspace: 0xff08,
  Enter: 0xff0d,
  Tab: 0xff09,
  Escape: 0xff1b
}

/**
 * Lets a phone type on a Remote Desktop. The component listens to the keyboard of the page while the focus is inside
 * it, and has no field that would bring up the keyboard of a phone. This puts one inside, takes what is typed there,
 * and gives the component a key event for each character.
 */
export const createRdpTouchKeyboard = ({
  root,
  setUnicode,
  onText,
  onKey,
  onOpen
}: {
  root: ShadowRoot
  /** Whether the component sends characters, or the keys at their places. */
  setUnicode: (on: boolean) => void
  onText: (text: string) => void
  onKey: (key: ConsoleKey) => void
  onOpen: (open: boolean) => void
}) => {
  const input = document.createElement('input')
  Object.assign(input, { autocapitalize: 'off', autocomplete: 'off', spellcheck: false, tabIndex: -1 })
  input.setAttribute('autocorrect', 'off')
  input.setAttribute('aria-hidden', 'true')
  // Not smaller than 16 px, or a phone zooms in on it.
  input.style.cssText =
    'position:absolute;bottom:0;left:0;width:1px;height:1px;opacity:0;border:0;padding:0;font-size:16px;pointer-events:none'
  root.append(input)

  const press = (down: boolean, init: KeyboardEventInit) =>
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', init))
  const withKeys = (send: () => void) => {
    setUnicode(false)
    send()
    setUnicode(document.activeElement?.shadowRoot === root && root.activeElement === input)
  }

  input.addEventListener('focus', () => {
    setUnicode(true)
    onOpen(true)
  })
  input.addEventListener('blur', () => {
    setUnicode(false)
    onOpen(false)
  })
  input.addEventListener('input', () => {
    if (input.value) onText(input.value)
    input.value = ''
  })
  for (const type of ['keydown', 'keyup'] as const)
    input.addEventListener(type, event => {
      // The text comes with `input`, and the component would type it a second time.
      event.stopPropagation()
      const keysym = touchKeysyms[event.key]
      if (keysym === undefined) return
      event.preventDefault()
      if (type === 'keydown') onKey({ keysym, code: event.key })
    })

  return {
    open: () => input.focus(),
    sendText: (text: string) => {
      setUnicode(true)
      for (const key of text) {
        press(true, { key })
        press(false, { key })
      }
    },
    sendChord: (chord: ConsoleChord) =>
      withKeys(() => {
        for (const { code } of chord) press(true, { code, key: code })
        for (const { code } of chord.toReversed()) press(false, { code, key: code })
      }),
    sendKey: (code: string, down: boolean) => withKeys(() => press(down, { code, key: code })),
    remove: () => input.remove()
  }
}

/** A key as noVNC sends it: an X11 keysym and the `KeyboardEvent.code` it comes from. */
export type ConsoleKey = { keysym: number; code: string }

const key = (keysym: number, code: string): ConsoleKey => ({ keysym, code })

const controlKey = key(0xffe3, 'ControlLeft')
const altKey = key(0xffe9, 'AltLeft')
const shiftKey = key(0xffe1, 'ShiftLeft')
const superKey = key(0xffeb, 'MetaLeft')

const deleteKey = key(0xffff, 'Delete')
const tabKey = key(0xff09, 'Tab')
const printScreenKey = key(0xff61, 'PrintScreen')
const functionKey = (number: number) => key(0xffbd + number, `F${number}`)

export const functionKeyNumbers = Array.from({ length: 12 }, (_, index) => index + 1)

/** A chord: every key goes down in order, then up in reverse. */
export type ConsoleChord = readonly ConsoleKey[]

export const ctrlAltDelete: ConsoleChord = [controlKey, altKey, deleteKey]
export const altTab: ConsoleChord = [altKey, tabKey]
export const superChord: ConsoleChord = [superKey]
export const printScreen: ConsoleChord = [printScreenKey]
export const ctrlAltFunction = (number: number): ConsoleChord => [controlKey, altKey, functionKey(number)]

export const chordModifiers = ['ctrl', 'alt', 'shift', 'super'] as const
export type ChordModifier = (typeof chordModifiers)[number]

const modifierKeys: Record<ChordModifier, ConsoleKey> = {
  ctrl: controlKey,
  alt: altKey,
  shift: shiftKey,
  super: superKey
}

/** The keys a custom chord can end in. */
export const chordTargets: readonly { id: string; label: string; key: ConsoleKey }[] = [
  ...'abcdefghijklmnopqrstuvwxyz'.split('').map(letter => ({
    id: letter,
    label: letter.toUpperCase(),
    key: key(letter.charCodeAt(0), `Key${letter.toUpperCase()}`)
  })),
  ...'0123456789'.split('').map(digit => ({ id: digit, label: digit, key: key(digit.charCodeAt(0), `Digit${digit}`) })),
  ...functionKeyNumbers.map(number => ({ id: `f${number}`, label: `F${number}`, key: functionKey(number) })),
  { id: 'escape', label: 'Esc', key: key(0xff1b, 'Escape') },
  { id: 'tab', label: 'Tab', key: tabKey },
  { id: 'enter', label: 'Enter', key: key(0xff0d, 'Enter') },
  { id: 'space', label: 'Space', key: key(0x20, 'Space') },
  { id: 'backspace', label: 'Backspace', key: key(0xff08, 'Backspace') },
  { id: 'delete', label: 'Delete', key: deleteKey },
  { id: 'insert', label: 'Insert', key: key(0xff63, 'Insert') },
  { id: 'home', label: 'Home', key: key(0xff50, 'Home') },
  { id: 'end', label: 'End', key: key(0xff57, 'End') },
  { id: 'page-up', label: 'Page Up', key: key(0xff55, 'PageUp') },
  { id: 'page-down', label: 'Page Down', key: key(0xff56, 'PageDown') },
  { id: 'up', label: '↑', key: key(0xff52, 'ArrowUp') },
  { id: 'down', label: '↓', key: key(0xff54, 'ArrowDown') },
  { id: 'left', label: '←', key: key(0xff51, 'ArrowLeft') },
  { id: 'right', label: '→', key: key(0xff53, 'ArrowRight') }
]

export const customChord = (modifiers: readonly ChordModifier[], targetId: string): ConsoleChord | null => {
  const target = chordTargets.find(candidate => candidate.id === targetId)
  if (!target) return null
  return [...chordModifiers.filter(modifier => modifiers.includes(modifier)).map(m => modifierKeys[m]), target.key]
}

/** The keysym of a typed character: Latin-1 keeps its code, anything else is a Unicode keysym. */
export const keysymOfCharacter = (character: string) => {
  const codePoint = character.codePointAt(0) ?? 0
  return codePoint < 0x100 ? codePoint : 0x01000000 + codePoint
}

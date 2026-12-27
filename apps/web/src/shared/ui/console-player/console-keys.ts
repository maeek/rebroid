/** A key as noVNC sends it: an X11 keysym and the `KeyboardEvent.code` it comes from. */
export type ConsoleKey = { keysym: number; code: string }

const key = (keysym: number, code: string): ConsoleKey => ({ keysym, code })

export const controlKey = key(0xffe3, 'ControlLeft')
const altKey = key(0xffe9, 'AltLeft')
export const shiftKey = key(0xffe1, 'ShiftLeft')
/** The right Alt key, the third level of most European layouts. */
export const altGrKey = key(0xfe03, 'AltRight')
const superKey = key(0xffeb, 'MetaLeft')

/** A chord: every key goes down in order, then up in reverse. */
export type ConsoleChord = readonly ConsoleKey[]

export const chordModifiers = ['ctrl', 'super', 'alt', 'shift'] as const
export type ChordModifier = (typeof chordModifiers)[number]

const modifierKeys: Record<ChordModifier, ConsoleKey> = {
  ctrl: controlKey,
  super: superKey,
  alt: altKey,
  shift: shiftKey
}

type ArrowName = 'up' | 'down' | 'left' | 'right'

/** A key of the on-screen keyboard. */
export type KeyCap = {
  label: string
  key: ConsoleKey
  /** How much of its row it takes, where a letter takes 1. */
  width?: number
  /** Names a key whose label is a picture. */
  arrow?: ArrowName
}

const character = (label: string, code: string): KeyCap => ({
  label: label.toUpperCase(),
  key: key(label.charCodeAt(0), code)
})
const characters = (labels: string, codes: readonly string[]) =>
  [...labels].map((label, index) => character(label, codes[index] ?? ''))
const letters = (labels: string) => [...labels].map(letter => character(letter, `Key${letter.toUpperCase()}`))
const named = (label: string, keysym: number, code: string, width?: number): KeyCap => ({
  label,
  key: key(keysym, code),
  width
})
const functionKeys = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_value, index) =>
    named(`F${from + index}`, 0xffbd + from + index, `F${from + index}`)
  )

const escape = named('Esc', 0xff1b, 'Escape', 1.3)
const backspace = named('Backspace', 0xff08, 'Backspace', 3)
const tab = named('Tab', 0xff09, 'Tab', 1.5)
const enter = named('Enter', 0xff0d, 'Enter', 2)
const space = named('Space', 0x20, 'Space', 4)
const remove = named('Del', 0xffff, 'Delete')
const printScreen = named('PrtSc', 0xff61, 'PrintScreen')
const digits = [...'1234567890'].map(digit => character(digit, `Digit${digit}`))
const arrows: KeyCap[] = [
  { label: '←', arrow: 'left', key: key(0xff51, 'ArrowLeft') },
  { label: '↑', arrow: 'up', key: key(0xff52, 'ArrowUp') },
  { label: '↓', arrow: 'down', key: key(0xff54, 'ArrowDown') },
  { label: '→', arrow: 'right', key: key(0xff53, 'ArrowRight') }
]
const navigation = [
  named('Ins', 0xff63, 'Insert'),
  remove,
  named('Home', 0xff50, 'Home'),
  named('End', 0xff57, 'End'),
  named('PgUp', 0xff55, 'PageUp'),
  named('PgDn', 0xff56, 'PageDown')
]
const beforeDigits = character('`', 'Backquote')
const afterDigits = characters('-=', ['Minus', 'Equal'])
const afterP = characters('[]\\', ['BracketLeft', 'BracketRight', 'Backslash'])
const afterL = characters(";'", ['Semicolon', 'Quote'])
const afterM = characters(',./', ['Comma', 'Period', 'Slash'])

/** A row of the on-screen keyboard. A modifier in it stays down until the next key. */
export type KeyRow = readonly (KeyCap | ChordModifier)[]

/** The keyboard in rows that a narrow panel has room for and a thumb can hit. */
export const keyRows: readonly KeyRow[] = [
  chordModifiers,
  [escape, ...functionKeys(1, 6)],
  [...functionKeys(7, 12), remove],
  digits,
  letters('qwertyuiop'),
  letters('asdfghjkl'),
  [...letters('zxcvbnm'), backspace],
  [tab, space, enter],
  [beforeDigits, ...afterDigits, ...afterP, ...afterL, ...afterM],
  arrows,
  [printScreen, ...navigation.filter(cap => cap !== remove)]
]

const capsByCode = new Map(
  keyRows.flatMap(row => row.flatMap(cap => (typeof cap === 'string' ? [] : [[cap.key.code, cap] as const])))
)

/** The key that types a character without a modifier, for a chord with a character of the phone's keyboard. */
export const characterCap = (text: string): KeyCap | null => {
  const wanted = text.toLowerCase().charCodeAt(0)
  return [...capsByCode.values()].find(cap => cap.key.keysym === wanted) ?? null
}

/** The keys of a phone's console that its own keyboard lacks. */
export const extraKeys = { escape, tab, arrows } as const

/** The key a person typed on their own keyboard, unless it is one that moves around the page. */
export const typedKeyCap = (code: string) =>
  /^(Key|Digit|F\d|Minus|Equal|Bracket|Backslash|Backquote|Semicolon|Quote|Comma|Period|Slash)/.test(code)
    ? (capsByCode.get(code) ?? null)
    : null

export const chordOf = (modifiers: readonly ChordModifier[], target?: KeyCap): ConsoleChord => [
  ...chordModifiers.filter(modifier => modifiers.includes(modifier)).map(modifier => modifierKeys[modifier]),
  ...(target ? [target.key] : [])
]

type Shortcut = { modifiers: readonly ChordModifier[]; target?: KeyCap }

const letter = (name: string) => letters(name)[0]

/** Chords the browser or the person's own system would keep for itself. */
export const shortcuts: readonly Shortcut[] = [
  { modifiers: ['ctrl', 'alt'], target: remove },
  { modifiers: ['alt'], target: tab },
  { modifiers: ['super'] },
  { modifiers: ['super'], target: letter('l') },
  { modifiers: ['alt'], target: functionKeys(4, 4)[0] },
  { modifiers: ['ctrl', 'shift'], target: escape },
  { modifiers: [], target: printScreen }
]

/** The text consoles of a Linux machine are behind Ctrl+Alt and one of these. */
export const consoleSwitchKeys = functionKeys(1, 12)

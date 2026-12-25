/** The keys that a phone's keyboard lacks. */
export const terminalKeys = ['escape', 'tab', 'left', 'up', 'down', 'right'] as const
export type TerminalKey = (typeof terminalKeys)[number]

const arrows: Partial<Record<TerminalKey, string>> = { up: 'A', down: 'B', right: 'C', left: 'D' }

/**
 * What a terminal sends for a key. Programs such as `vim` and `less` switch the arrows to another form, which
 * `applicationArrows` says. An arrow with Ctrl has one form only.
 */
export const terminalKeyInput = (key: TerminalKey, { ctrl = false, applicationArrows = false } = {}) => {
  if (key === 'escape') return '\u001b'
  if (key === 'tab') return '\t'
  const arrow = arrows[key]
  if (ctrl) return `\u001b[1;5${arrow}`
  return `\u001b${applicationArrows ? 'O' : '['}${arrow}`
}

/** What a character sends together with Ctrl. Text that has no such form, such as a pasted word, stays as it is. */
export const withCtrl = (text: string) => {
  if (text === ' ') return '\u0000'
  return /^[@-_a-z]$/.test(text) ? String.fromCharCode(text.toUpperCase().charCodeAt(0) & 0x1f) : text
}

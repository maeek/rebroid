export type CommandLine = { command: string[]; complete: boolean }

const whitespace = /\s/

/**
 * Splits a line into a program and its arguments. Whitespace separates them, single and double quotes keep them
 * together, and a backslash takes the next character as it is, except in single quotes. Nothing is expanded.
 */
export const parseCommandLine = (line: string): CommandLine => {
  const command: string[] = []
  // Null between entries, so that an empty pair of quotes still makes one.
  let entry: string | null = null
  let quote: string | null = null
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]
    if (character === '\\' && quote !== "'") {
      const next = line[index + 1]
      if (next === undefined) return { command, complete: false }
      // In double quotes a backslash only escapes what would end them, or itself.
      const escapes = quote === null || next === '"' || next === '\\'
      entry = (entry ?? '') + (escapes ? next : character + next)
      index += 1
    } else if (quote !== null) {
      if (character === quote) quote = null
      else entry = (entry ?? '') + character
    } else if (character === '"' || character === "'") {
      quote = character
      entry ??= ''
    } else if (whitespace.test(character)) {
      if (entry !== null) command.push(entry)
      entry = null
    } else entry = (entry ?? '') + character
  }
  if (quote !== null) return { command, complete: false }
  if (entry !== null) command.push(entry)
  return { command, complete: true }
}

const quoted = (entry: string) => {
  if (entry && !/[\s'"\\]/.test(entry)) return entry
  if (!entry.includes("'")) return `'${entry}'`
  return `"${entry.replace(/["\\]/g, match => `\\${match}`)}"`
}

/** The line that `parseCommandLine` splits into the same entries. */
export const formatCommandLine = (command: readonly string[]) => command.map(quoted).join(' ')

const accents: Record<string, string> = {
  a: 'à',
  c: 'ç',
  e: 'é',
  i: 'ï',
  n: 'ñ',
  o: 'ö',
  s: 'š',
  u: 'ü',
  y: 'ý',
  z: 'ž',
  A: 'Å',
  C: 'Ç',
  E: 'É',
  I: 'Ï',
  N: 'Ñ',
  O: 'Ö',
  S: 'Š',
  U: 'Ü',
  Y: 'Ý',
  Z: 'Ž'
}

const pluralTypes = new Set(['plural', 'select', 'selectordinal'])

const accent = (text: string) => text.replace(/[A-Za-z]/g, letter => accents[letter] ?? letter)

/** Index just past the brace that closes the one at `start`. */
const skipBraces = (message: string, start: number) => {
  let depth = 0
  for (let index = start; index < message.length; index++) {
    if (message[index] === '{') depth++
    if (message[index] === '}' && --depth === 0) return index + 1
  }
  return message.length
}

/** Accents literal text and keeps ICU arguments, plural selectors, `#` and rich-text tags intact. */
const pseudoText = (message: string): string => {
  let output = ''
  let index = 0
  while (index < message.length) {
    const char = message[index]
    if (char === '<') {
      const end = message.indexOf('>', index)
      const stop = end === -1 ? message.length : end + 1
      output += message.slice(index, stop)
      index = stop
    } else if (char === '{') {
      const end = skipBraces(message, index)
      output += pseudoArgument(message.slice(index, end))
      index = end
    } else {
      output += accent(char)
      index++
    }
  }
  return output
}

/** `{name}` and `{n, number}` stay as written; plural and select branches are accented. */
const pseudoArgument = (argument: string) => {
  const parts = argument.slice(1, -1).split(',')
  if (parts.length < 3 || !pluralTypes.has(parts[1].trim())) return argument
  const head = `{${parts[0]},${parts[1]},`
  const body = argument.slice(head.length, -1)
  let output = ''
  let index = 0
  while (index < body.length) {
    if (body[index] === '{') {
      const end = skipBraces(body, index)
      output += `{${pseudoText(body.slice(index + 1, end - 1))}}`
      index = end
    } else {
      output += body[index]
      index++
    }
  }
  return `${head}${output}}`
}

/** Stretches a message by about a third with accented letters, so clipped or untranslated text stands out. */
export const pseudoLocalize = (message: string) => {
  const padding = '~'.repeat(Math.ceil(message.length / 3))
  return `[${pseudoText(message)}${padding}]`
}

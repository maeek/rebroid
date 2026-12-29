/**
 * Which values of Docker's configuration look like secrets. It is a guess from names and shapes, and it only decides
 * what stays covered on the screen until someone asks for it. It protects nothing: the value is in the page already.
 */

/** What stands in for a covered value, always of the same length, so that it tells nothing about the value. */
export const secretMask = '••••••••'

/** What Rebroid answers in place of a value it does not hand out. */
export const withheldValue = '(hidden)'

const secretPart = /passw(?:or)?d|passphrase|secret|token(?!i[sz])|credential|api[-_.]?key|basic[-_.]?auth/i
const secretWords = new Set(['key', 'keys', 'pass', 'psk', 'pwd', 'authorization'])
/** Names such as `GPG_KEY`, which name something public. */
const publicWords = new Set(['public', 'pub', 'gpg', 'sandbox'])
/** Names such as `PASSWORD_FILE` say where a secret is, or how it is handled, not what it is. */
const aboutSecretWords = new Set(['file', 'path', 'dir', 'ttl', 'timeout', 'length', 'expiry', 'enabled', 'algorithm'])
/** The shell's working directory. */
const plainNames = new Set(['PWD', 'OLDPWD'])
const plainValue = /^(?:true|false|yes|no|on|off|null|none)$/i

const urlPassword = /\b[a-z][a-z\d+.-]{0,30}:\/\/[^\s/?#@:'"]*:([^\s/?#'"]+)@/gi
/** `--name=value`, `--name value`, `NAME=value`, `name: value` and `"name":"value"`. */
const assignment =
  /(?<![\w.-])(-{0,2}[a-z_][\w.-]*)(?:["']?\s*[=:]\s*(?!\/\/)|(?=\s)(?<=(?:^|[\s"'])-{1,2}[\w.-]*)\s+(?!-))((?:bearer\s+|basic\s+)?(?:"(?:[^"\\]|\\.)*"|\\"(?:(?!\\")[^])*\\"|'[^']*'|(?:(?![,;&][\w.-]+=)\S)+))/gi

const isSecretName = (name: string) => {
  if (plainNames.has(name)) return false
  const words = name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter(Boolean)
  if (aboutSecretWords.has(words.at(-1) ?? '')) return false
  if (secretPart.test(name) || words.at(-1) === 'auth') return true
  return words.some((word, index) => secretWords.has(word) && !publicWords.has(words[index - 1] ?? ''))
}

type TextPart = { text: string; secret: boolean }

const secretRanges = (text: string) => {
  const ranges: [start: number, end: number][] = []
  for (const match of text.matchAll(urlPassword)) {
    const end = match.index + match[0].length - 1
    ranges.push([end - match[1].length, end])
  }
  assignment.lastIndex = 0
  for (let match = assignment.exec(text); match; match = assignment.exec(text)) {
    const [whole, name, value] = match
    const end = match.index + whole.length
    if (isSecretName(name) && !plainValue.test(value)) ranges.push([end - value.length, end])
    // The value may hold a name of its own, as in `-e PASSWORD=x`.
    else assignment.lastIndex = match.index + name.length
  }
  return ranges.sort((a, b) => a[0] - b[0])
}

/** Splits a command or other text into what may show and the secrets in it. */
const splitSecrets = (text: string): TextPart[] => {
  const parts: TextPart[] = []
  let position = 0
  for (const [start, end] of secretRanges(text)) {
    if (end <= position) continue
    if (start > position) parts.push({ text: text.slice(position, start), secret: false })
    parts.push({ text: text.slice(Math.max(start, position), end), secret: true })
    position = end
  }
  if (position < text.length) parts.push({ text: text.slice(position), secret: false })
  return parts
}

export const hasSecret = (text: string) => splitSecrets(text).some(part => part.secret)

/** The text with a mask in place of each secret in it. */
export const maskSecrets = (text: string) =>
  splitSecrets(text)
    .map(part => (part.secret ? secretMask : part.text))
    .join('')

/** Whether a named value, such as an environment variable, an option or a label, looks like a secret. */
export const isSecretVariable = (name: string, value: string) => {
  if (!value || value === withheldValue || plainValue.test(value)) return false
  return isSecretName(name) || hasSecret(value)
}

/** A named value with a mask in place of it, or of the secrets within it. */
export const maskVariable = (name: string, value: string) => {
  if (!isSecretVariable(name, value)) return value
  return isSecretName(name) ? secretMask : maskSecrets(value)
}

/** Whether an argument is the value of a secret option before it, as in `--password`, `x`. */
export const followsSecretOption = (previous: string | undefined, argument: string) =>
  previous !== undefined && /^--?[\w.-]+$/.test(previous) && !argument.startsWith('-') && isSecretName(previous)

/** The arguments of a command as one line, quoted where that keeps them apart. */
export const joinArguments = (args: readonly string[]) =>
  args.map(argument => (!argument || /[\s"']/.test(argument) ? JSON.stringify(argument) : argument)).join(' ')

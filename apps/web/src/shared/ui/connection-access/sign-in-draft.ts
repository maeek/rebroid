import { displayNameLength } from '@/shared/model/input-limits'
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'
import type { SavedSignIn, SaveSignIn } from '@rebroid/core/contracts/saved-sign-ins'

export const signInMethods = ['password', 'key'] as const
export type SignInMethod = (typeof signInMethods)[number]

/** What the form of a sign-in holds. A name of null was not typed, so it follows the user name. */
export type SignInDraft = {
  name: string | null
  username: string
  domain: string
  method: SignInMethod
  password: string
  /** The text of the chosen file, or empty. */
  privateKey: string
  /** The text of the OpenSSH certificate of the key, or empty. */
  certificate: string
  /** Empty to be asked for it at every connection. */
  passphrase: string
}
export type SignInField = 'name' | 'username' | 'password' | 'privateKey'

export const newSignInDraft: SignInDraft = {
  name: null,
  username: '',
  domain: '',
  method: 'password',
  password: '',
  privateKey: '',
  certificate: '',
  passphrase: ''
}

/** A saved sign-in to change. Its password or key is not known here. */
export const signInDraftOf = ({ name, username, domain, secret }: SavedSignIn): SignInDraft => ({
  ...newSignInDraft,
  name,
  username,
  domain,
  method: secret === 'key' ? 'key' : 'password'
})

/** The name that is shown and saved while none was typed. */
export const signInName = ({ name, username }: SignInDraft, fallback = '') =>
  name ?? (username.trim() || fallback).slice(0, displayNameLength.max)

/** Which fields a sign-in has for one protocol. Without one, it is for any. */
export const signInFieldsFor = (protocol?: RemoteDesktopProtocol) => ({
  username: protocol !== 'vnc',
  domain: protocol === undefined || protocol === 'rdp',
  key: protocol === undefined || protocol === 'ssh'
})

const secretOf = (
  { password, privateKey, certificate, passphrase }: SignInDraft,
  method: SignInMethod
): SaveSignIn['secret'] => {
  if (method === 'password') return password ? { type: 'password', password } : undefined
  if (!privateKey) return undefined
  return { type: 'key', privateKey, ...(certificate && { certificate }), ...(passphrase && { passphrase }) }
}

/** What the draft would save, and which fields keep it from that. `saved` is the sign-in that it changes. */
export const readSignInDraft = (
  draft: SignInDraft,
  {
    protocol,
    saved,
    fallbackName
  }: { protocol?: RemoteDesktopProtocol; saved?: SavedSignIn; fallbackName?: string } = {}
): { input: SaveSignIn; invalid: SignInField[] } => {
  const fields = signInFieldsFor(protocol)
  const method = fields.key ? draft.method : 'password'
  const secret = secretOf(draft, method)
  const input = {
    name: signInName(draft, fallbackName).trim(),
    username: fields.username ? draft.username.trim() : '',
    domain: fields.domain ? draft.domain.trim() : '',
    ...(secret && { secret })
  }
  const invalid: SignInField[] = []
  if (input.name.length < displayNameLength.min || input.name.length > displayNameLength.max) invalid.push('name')
  // A sign-in for any protocol may be the password of a VNC server, which has no user names.
  if (!input.username && (method === 'key' || (protocol && fields.username))) invalid.push('username')
  if (!secret && saved?.secret !== method) invalid.push(method === 'key' ? 'privateKey' : 'password')
  return { input, invalid }
}

/** A saved sign-in in a list to choose from: its name, and the user name where the name does not say it. */
export const signInLabel = ({ name, username }: SavedSignIn) =>
  username && name !== username && !name.startsWith(`${username} (`) ? `${name} (${username})` : name

/** Whether a saved sign-in has what the protocol signs in with. */
export const signInFits = ({ username, secret }: SavedSignIn, protocol: RemoteDesktopProtocol) => {
  if (protocol === 'vnc') return secret === 'password'
  return username !== '' && (secret === 'password' || (secret === 'key' && protocol === 'ssh'))
}

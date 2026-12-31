import { displayNameLength } from '@/shared/model/input-limits'
import { deleteSignIn, savedSignInsQuery, saveSignIn } from './saved-sign-ins-query'
import { newSignInDraft, readSignInDraft, signInFieldsFor } from './sign-in-draft'
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values'
import type { SaveSignIn } from '@rebroid/core/contracts/saved-sign-ins'
import type { QueryClient } from '@tanstack/react-query'

/** What a person typed to sign in to a computer, over any protocol. */
export type TypedSignIn = {
  username?: string
  domain?: string
  password?: string
  privateKey?: string
  certificate?: string
  passphrase?: string
}

/** The user and the connection, or the connection alone where both are too long or there is no user name. */
const defaultName = (username: string, connection: string) => {
  const name = username ? `${username} (${connection})` : connection
  return name.length <= displayNameLength.max ? name : connection
}

const inputOf = (typed: TypedSignIn, protocol: RemoteDesktopProtocol, connection: string): SaveSignIn => {
  const { username = '', domain = '', password = '', privateKey = '', certificate = '', passphrase = '' } = typed
  const draft = { ...newSignInDraft, username, domain, password, privateKey, certificate, passphrase }
  return readSignInDraft(
    { ...draft, name: defaultName(username.trim(), connection), method: privateKey ? 'key' : 'password' },
    { protocol }
  ).input
}

/**
 * Saves a sign-in that a computer has just accepted, uses it for that connection from now on, and returns its id.
 * `replaces` is the saved one that the connection used before: that one is changed, and keeps its name.
 */
export const saveTypedSignIn = async (
  queryClient: QueryClient,
  typed: TypedSignIn,
  {
    protocol,
    connection,
    replaces,
    choose
  }: {
    protocol: RemoteDesktopProtocol
    /** The name of the connection. */
    connection: string
    replaces: string | null
    choose: (signInId: string) => Promise<unknown>
  }
): Promise<string> => {
  const input = inputOf(typed, protocol, connection)
  const reload = () => void queryClient.invalidateQueries({ queryKey: savedSignInsQuery.queryKey })
  if (replaces !== null) {
    const { signIns } = await queryClient.fetchQuery({ ...savedSignInsQuery, staleTime: 0 })
    const saved = signIns.find(({ id }) => id === replaces)
    // One that was deleted meanwhile is saved as a new one.
    if (saved) {
      const fields = signInFieldsFor(protocol)
      const { name, username, domain } = saved
      // Other connections may use what this protocol does not ask for.
      const kept = { name, ...(!fields.username && { username }), ...(!fields.domain && { domain }) }
      await saveSignIn({ ...input, ...kept }, replaces)
      reload()
      return replaces
    }
  }
  const { id } = await saveSignIn(input)
  try {
    await choose(id)
  } catch (error) {
    // The person is told that it was not saved, so nothing of it stays.
    await deleteSignIn(id).catch(() => undefined)
    throw error
  } finally {
    reload()
  }
  return id
}

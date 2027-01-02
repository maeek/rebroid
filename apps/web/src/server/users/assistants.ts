import 'server-only'
import { getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { readUsersFile } from '@/server/auth/user-store'
import { findAssistant, listAssistants, listEveryAssistant } from '@/server/persistence/assistants-repository'
import type { OwnedAssistant } from '@/shared/contracts/assistant'

/** The assistants of the person at the browser. */
export const readOwnAssistants = async () => listAssistants((await getCurrentUser()).id)

export const readOwnAssistant = async (id: string) => {
  const user = await getCurrentUser()
  const found = findAssistant(id)
  return found?.ownerId === user.id ? found.assistant : null
}

/** The assistants of every account, for the administrator at the browser. */
export const readEveryAssistant = async (): Promise<OwnedAssistant[]> => {
  await requireAdmin()
  const names = new Map((await readUsersFile()).users.map(({ id, name, username }) => [id, name || username]))
  return listEveryAssistant().map(({ ownerId, assistant }) => ({
    ...assistant,
    owner: { id: ownerId, name: names.get(ownerId) ?? ownerId }
  }))
}

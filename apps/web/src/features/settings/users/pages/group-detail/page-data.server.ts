import { requireAdmin } from '@/server/auth/authorization'
import { countGroupMembers, readGroupById } from '@/server/persistence/users-repository'

export const getGroupDetailPageData = async (id: string) => {
  await requireAdmin()
  return { group: readGroupById(id), memberCount: countGroupMembers(id)[id] ?? 0 }
}

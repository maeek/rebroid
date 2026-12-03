import { requireAdmin } from '@/server/auth/authorization'
import { readGroupById } from '@/server/persistence/users-repository'

export const getGroupDetailPageData = async (id: string) => {
  await requireAdmin()
  return { group: readGroupById(id) }
}

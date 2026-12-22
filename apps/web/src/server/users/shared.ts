import { revalidatePath } from 'next/cache'
import { getCurrentSessionIdentity, requireAdmin } from '@/server/auth/authorization'
import { pagePath } from '@/shared/navigation/path'

export const requireAdminUser = async () => {
  const admin = await requireAdmin()
  return { ...admin, identity: await getCurrentSessionIdentity() }
}

export const revalidateUsersPage = () => {
  revalidatePath(pagePath('/admin/security/users'))
}

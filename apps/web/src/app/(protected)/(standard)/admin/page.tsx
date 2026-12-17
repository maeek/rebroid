import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/server/auth/authorization'
import { hasPermission } from '@/shared/permissions/permissions'

export default async function AdministrationPage() {
  const user = await getCurrentUser()
  if (user.isPlatformAdmin) redirect('/platform/services')
  if (hasPermission(user.effectivePermissions, 'apks:review')) redirect('/registry?view=review')
  redirect('/machines')
}

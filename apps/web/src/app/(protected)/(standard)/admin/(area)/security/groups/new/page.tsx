import { NewGroupPageClient } from '@/features/settings/users/pages/group-new/page-client'
import { requireAdmin } from '@/server/auth/authorization'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/security/groups/new')

export default async function NewGroupPage() {
  await requireAdmin()
  return <NewGroupPageClient />
}

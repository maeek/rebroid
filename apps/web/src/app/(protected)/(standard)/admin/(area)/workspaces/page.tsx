import { SectionPageEntry } from '@/features/section-pages/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/workspaces')

export default function WorkspacesPage() {
  return <SectionPageEntry page='/admin/workspaces' />
}

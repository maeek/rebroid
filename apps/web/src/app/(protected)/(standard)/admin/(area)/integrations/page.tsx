import { SectionPageEntry } from '@/features/section-pages/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/integrations')

export default function IntegrationsPage() {
  return <SectionPageEntry page='/admin/integrations' />
}

import { SectionPageEntry } from '@/features/section-pages/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/security')

export default function SecurityPage() {
  return <SectionPageEntry page='/admin/security' />
}

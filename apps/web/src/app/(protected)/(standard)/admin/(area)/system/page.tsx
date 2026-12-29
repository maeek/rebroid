import { SectionPageEntry } from '@/features/section-pages/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/system')

export default function SystemPage() {
  return <SectionPageEntry page='/admin/system' />
}

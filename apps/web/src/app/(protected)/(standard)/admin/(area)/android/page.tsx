import { SectionPageEntry } from '@/features/section-pages/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/android')

export default function AndroidPage() {
  return <SectionPageEntry page='/admin/android' />
}

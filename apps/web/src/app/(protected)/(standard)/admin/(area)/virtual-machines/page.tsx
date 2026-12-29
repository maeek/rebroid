import { SectionPageEntry } from '@/features/section-pages/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines')

export default function VirtualMachinesPage() {
  return <SectionPageEntry page='/admin/virtual-machines' />
}

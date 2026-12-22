import { machineSectionPage } from '@/features/virtual-machines/machine/machine-page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/machines/vm/[hostId]/[uuid]/hardware')

export default machineSectionPage('hardware')

import { pageMetadata } from '@/shared/navigation/page-metadata'

export { VmConsolePage as default } from '@/features/virtual-machines/console/vm-console-page'
export const generateMetadata = pageMetadata('/viewer/vm/[hostId]/[uuid]')

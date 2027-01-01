import { pageMetadata } from '@/shared/navigation/page-metadata'
import { NewRemoteDesktop } from '../new-remote-desktop'

export const generateMetadata = pageMetadata('/machines/new/rdp')

export default function NewRdpPage() {
  return <NewRemoteDesktop protocol='rdp' />
}

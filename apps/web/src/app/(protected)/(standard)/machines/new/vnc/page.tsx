import { pageMetadata } from '@/shared/navigation/page-metadata'
import { NewRemoteDesktop } from '../new-remote-desktop'

export const generateMetadata = pageMetadata('/machines/new/vnc')

export default function NewVncPage() {
  return <NewRemoteDesktop protocol='vnc' />
}

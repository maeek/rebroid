import { pageMetadata } from '@/shared/navigation/page-metadata'
import { NewRemoteDesktop } from '../new-remote-desktop'

export const generateMetadata = pageMetadata('/machines/new/ssh')

export default function NewSshPage() {
  return <NewRemoteDesktop protocol='ssh' />
}

import { remoteDesktopSectionPage } from '@/features/remote-desktops/desktop/remote-desktop-page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/machines/remote/[id]/diagnostics')

export default remoteDesktopSectionPage('diagnostics')

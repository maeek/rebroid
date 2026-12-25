import { pageMetadata } from '@/shared/navigation/page-metadata'

export { RemoteDesktopViewerPage as default } from '@/features/remote-desktops/viewer/remote-desktop-viewer-page'
export const generateMetadata = pageMetadata('/viewer/remote/[id]')

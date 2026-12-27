import { pageMetadata } from '@/shared/navigation/page-metadata'

export { WorkspaceViewerPage as default } from '@/features/container-workspaces/viewer/workspace-viewer-page'
export const generateMetadata = pageMetadata('/viewer/containers/[id]')

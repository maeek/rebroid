import { workspaceSectionPage } from '@/features/container-workspaces/workspace/workspace-page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/machines/containers/[id]/workflows')

export default workspaceSectionPage('workflows')

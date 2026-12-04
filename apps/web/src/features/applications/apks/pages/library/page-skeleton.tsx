import { ApkLibraryPageClient } from './page-client'

export const ApkLibraryPageLoading = ({ canPublish = false }: { canPublish?: boolean } = {}) => (
  <ApkLibraryPageClient
    initialData={{ entries: [], canDelete: false, canBlock: false, canPublish }}
    loading
  />
)

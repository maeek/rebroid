'use client'

import { BackupsPage } from './backups-page'

export const BackupsPageSkeleton = () => (
  <BackupsPage
    files={[]}
    jobs={[]}
    restoreResult={null}
    loading
  />
)

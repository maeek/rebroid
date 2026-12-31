import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { AuthPage } from '@/features/auth/components/auth-page'
import { setupRestoreOffered } from '@/server/backups/restore-service'
import { usageSetupPath } from '@/shared/model/auth-return-path'
import { SetupBackupPageClient } from './page-client'

/** The layout lets only the initial administrator here, and only while the setup is pending. */
export const SetupBackupPageEntry = async ({ restore }: { restore: ReactNode }) => {
  if (!(await setupRestoreOffered())) redirect(usageSetupPath)
  return (
    <AuthPage wide>
      <SetupBackupPageClient restore={restore} />
    </AuthPage>
  )
}

export const SetupBackupPageLoadingEntry = () => (
  <AuthPage wide>
    <SetupBackupPageClient loading />
  </AuthPage>
)

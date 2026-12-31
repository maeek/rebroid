import { SetupBackupPageEntry } from '@/features/auth/pages/setup-backup/page-entry'
import { SetupRestore } from '@/features/settings/backups/setup-restore'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/setup/backup')

export default function SetupBackupPage() {
  return <SetupBackupPageEntry restore={<SetupRestore />} />
}

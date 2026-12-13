import { RequiredPasswordChangePageEntry } from '@/features/auth/pages/required-password-change/page-entry'
import { SetupRestore } from '@/features/settings/backups/setup-restore'

export default function RequiredPasswordChangePage(props: { searchParams: Promise<{ returnTo?: string | string[] }> }) {
  return (
    <RequiredPasswordChangePageEntry
      {...props}
      restore={<SetupRestore />}
    />
  )
}

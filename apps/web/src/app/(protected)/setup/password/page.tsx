import { RequiredPasswordChangePageEntry } from '@/features/auth/pages/required-password-change/page-entry'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/setup/password')

export default function RequiredPasswordChangePage(props: { searchParams: Promise<{ returnTo?: string | string[] }> }) {
  return <RequiredPasswordChangePageEntry {...props} />
}

import { RegistryApksPage } from '@/features/applications/apks/pages/registry/registry-page'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/registry/apks')

export default function Page() {
  return <RegistryApksPage />
}

import { pageMetadata } from '@/shared/navigation/page-metadata'

/** The list opens the APK the address names; an APK the account cannot see leaves only the list. */
export { RegistryApksPage as default } from '@/features/applications/apks/pages/registry/registry-page'
export const generateMetadata = pageMetadata('/registry/apks/[id]')

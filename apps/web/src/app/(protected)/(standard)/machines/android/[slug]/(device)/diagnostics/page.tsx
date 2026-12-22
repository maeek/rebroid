import { pageMetadata } from '@/shared/navigation/page-metadata'

export { ApplicationDiagnosticsEntry as default } from '@/features/applications/pages/application-viewer/page-entry'
export const generateMetadata = pageMetadata('/machines/android/[slug]/diagnostics')

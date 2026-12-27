import { useTranslations } from 'next-intl'
import { FileBrowserLoading } from '@/shared/ui/file-browser/file-browser-loading'
import { runtimeFileFolders } from './downloads-tools-section-model'

export const DownloadsToolsLoading = () => (
  <FileBrowserLoading
    {...runtimeFileFolders(useTranslations('viewer.files'))}
    canCreateFolders
    canUpload
  />
)

import { useTranslations } from 'next-intl'
import { FileBrowserLoading } from '@/shared/ui/file-browser/file-browser-loading'

/** `MachineFileBrowser` before its machine is known. `start` is the folder that it will open. */
export const MachineFilesLoading = ({ start = '', canUpload = true }: { start?: string; canUpload?: boolean }) => {
  const t = useTranslations('sharedUi.machineFiles')
  return (
    <FileBrowserLoading
      start={start}
      roots={[{ path: start, label: start || t('home') }]}
      canUpload={canUpload}
    />
  )
}

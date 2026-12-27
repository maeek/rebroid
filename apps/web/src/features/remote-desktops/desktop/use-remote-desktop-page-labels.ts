import { useTranslations } from 'next-intl'
import type { RemoteDesktopView } from '@/shared/model/machines/remote-desktop'
import type { MachinePageLabels } from '@/shared/ui/device-page/machine-page-layout'

/** What the page of a remote desktop calls its parts. */
export const useRemoteDesktopPageLabels = (view: RemoteDesktopView): MachinePageLabels => {
  const t = useTranslations('remoteDesktops.page')
  return {
    workspace: t('layout.sections'),
    viewer: t('layout.screen'),
    viewerTitle: t('layout.openScreen'),
    screen: t('layout.screen'),
    back: t('layout.backTo', { view: t(`views.${view}`) }),
    screenTitle: t('layout.remoteDesktop')
  }
}

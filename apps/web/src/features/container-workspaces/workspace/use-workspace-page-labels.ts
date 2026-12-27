import { useTranslations } from 'next-intl'
import type { ContainerWorkspaceView } from '@/shared/model/machines/container-workspace'
import type { MachinePageLabels } from '@/shared/ui/device-page/machine-page-layout'

/** What the page of a container calls its parts. */
export const useWorkspacePageLabels = (view: ContainerWorkspaceView): MachinePageLabels => {
  const t = useTranslations('containerWorkspaces.page')
  return {
    workspace: t('layout.sections'),
    viewer: t('layout.screen'),
    viewerTitle: t('layout.openScreen'),
    screen: t('layout.screen'),
    back: t('layout.backTo', { view: t(`views.${view}`) }),
    screenTitle: t('layout.container')
  }
}

import {
  IconAppWindow,
  IconCopy,
  IconDeviceMobile,
  IconFileExport,
  IconPlayerPlay,
  IconPlayerStop,
  IconSettings,
  IconTrash,
  IconX
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useOpenAppAsMe } from '@/hooks/use-open-app-as-me'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { pagePath } from '@/shared/navigation/path'
import { machineActionGroups, type MachineActionGroup } from '@/shared/ui/machine-actions/machine-action'
import { useExportDeviceDefinition } from './export-device-definition'
import type { RecentApp } from '@/shared/contracts/recent-app'

type DeviceActions = {
  /** Its screen can be opened now. */
  liveScreen: boolean
  canClone: boolean
  /** Something changes it now, so it can neither start nor stop. */
  busy: boolean
  /** It waits for a change of several devices, so it cannot be deleted either. */
  locked?: boolean
  /** Left out where it cannot be started, stopped or deleted. */
  start?: () => void
  stop?: () => void
  remove?: () => void
}

/** The menu of an Android device, for the lists that hold devices. Each brings its own way to start, stop and delete. */
export const useDeviceActionGroups = ({ onCloned }: { onCloned?: () => void } = {}) => {
  const t = useTranslations('sharedUi.machineActions')
  const exportDefinition = useExportDeviceDefinition()
  const { isCloning, openAppAsMe } = useOpenAppAsMe()
  return (
    { id, status }: Pick<RecentApp, 'id' | 'status'>,
    { liveScreen, canClone, busy, locked = false, start, stop, remove }: DeviceActions
  ): MachineActionGroup[] =>
    machineActionGroups({
      open: [
        { id: 'open', label: t('open'), icon: IconAppWindow, href: appResourceHref(id) },
        liveScreen && {
          id: 'liveScreen',
          label: t('liveScreen'),
          icon: IconDeviceMobile,
          href: pagePath('/viewer/devices/[id]', { id })
        }
      ],
      power: [
        start && { id: 'start', label: t('start'), icon: IconPlayerPlay, disabled: busy || locked, onSelect: start },
        stop && { id: 'stop', label: t('stop'), icon: IconPlayerStop, disabled: busy || locked, onSelect: stop }
      ],
      edit: [
        {
          id: 'configuration',
          label: t('configuration'),
          icon: IconSettings,
          href: appResourceHref(id, 'configuration')
        },
        {
          id: 'exportDefinition',
          label: t('exportDefinition'),
          icon: IconFileExport,
          onSelect: () => void exportDefinition(id)
        },
        canClone && {
          id: 'clone',
          label: t('copyToMine'),
          icon: IconCopy,
          disabled: isCloning,
          onSelect: () => void openAppAsMe(id, onCloned)
        }
      ],
      danger: [
        remove && {
          id: 'delete',
          label: status === 'provisioning' ? t('cancelAndDelete') : t('delete'),
          icon: status === 'provisioning' ? IconX : IconTrash,
          disabled: status === 'removing' || locked,
          onSelect: remove
        }
      ]
    })
}

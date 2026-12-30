import { useTranslations } from 'next-intl'
import { areaSections, type ResourceSection } from './insight-markers'
import type { EditorDevice } from './hardware-rows'
import type { VirtualMachinePendingChange } from '@/shared/contracts/virtual-machines'

/** Names what a pending change or an unsupported value is about, and opens the place where it is edited. */
export const useInsightPlaces = ({
  devices,
  hasSection,
  onDevice,
  onSection
}: {
  devices: readonly EditorDevice[]
  /** Whether the list shows a section now. */
  hasSection: (section: ResourceSection) => boolean
  onDevice: (id: string) => void
  onSection: (section: ResourceSection) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const e = useTranslations('virtualMachines.machine.devices.editor')
  const tHost = useTranslations('virtualMachines.machine.devices.host')
  const settingNames: Record<string, string> = {
    'setting:cpu': e('model'),
    'setting:vcpus': t('resources.vcpus'),
    'setting:firmware': tHost('firmware'),
    'setting:launchSecurity': tHost('launchSecurity')
  }
  const areaNames: Record<string, string> = {
    processor: e('cpu'),
    memory: e('ram'),
    boot: e('boot'),
    platform: t('pending.platform')
  }
  const deviceName = (id: string) => devices.find(item => item.id === id)?.row.name
  const openDevice = (id: string) => (deviceName(id) ? () => onDevice(id) : undefined)

  return {
    changeName: (change: VirtualMachinePendingChange) =>
      change.scope === 'device'
        ? (deviceName(change.id) ?? change.summary ?? change.id)
        : (areaNames[change.area ?? 'platform'] ?? change.id),
    openChange: (change: VirtualMachinePendingChange) => {
      if (change.scope === 'device') return openDevice(change.id)
      const section = change.area ? areaSections[change.area] : undefined
      return section && hasSection(section) ? () => onSection(section) : undefined
    },
    subjectName: (subject: string) => settingNames[subject] ?? deviceName(subject) ?? subject,
    openSubject: (subject: string) =>
      subject === 'setting:cpu' || subject === 'setting:vcpus' ? () => onSection('cpu') : openDevice(subject)
  }
}

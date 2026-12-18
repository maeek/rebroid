'use client'

import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { noHardwareLinks, type MachineHardwareLinks } from '../../admin/hardware-links'
import { machineDeviceItems, type HardwareLabel } from './device-items'
import { DeviceList } from './device-list'
import { MachineDefinitionEditor } from './machine-definition-editor'
import type { HostReadStatus, VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

/**
 * The Devices subpage: the machine's disks, network interfaces and graphics as one flat list. Administrators who may
 * edit the definition get the editor, whose left-hand list is the same list, instead.
 */
export const MachineDevicesSection = ({
  machine,
  host,
  links = noHardwareLinks,
  editable = false
}: {
  machine: VirtualMachineDetailRead['machine']
  host: HostReadStatus
  /** Where disks and networks open, for administrators. */
  links?: MachineHardwareLinks
  /** Offers the editor to accounts that may edit details. The orchestrator refuses an owner the settings that connect a device (files, networks, listen addresses) and raw XML. */
  editable?: boolean
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const tHardware = useTranslations('virtualMachines.admin.machine.hardware')
  if (editable) {
    return (
      <MachineDefinitionEditor
        hostId={machine.hostId}
        uuid={machine.uuid}
        host={host}
        links={links}
      />
    )
  }
  if (!machine.disks || !machine.interfaces || !machine.graphics) {
    return (
      <Notice
        tone='info'
        title={tHardware('hidden')}
      />
    )
  }
  const label: HardwareLabel = key => tHardware(key as never)
  return (
    <DeviceList
      items={machineDeviceItems(machine, links, label)}
      empty={t('empty')}
    />
  )
}

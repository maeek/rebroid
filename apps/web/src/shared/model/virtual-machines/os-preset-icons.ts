import type { VirtualMachineOsPresetId } from '@/shared/contracts/virtual-machines'
import type { MachineIconKey } from '@rebroid/core/machines/icons'

const presetIcons: Record<VirtualMachineOsPresetId, MachineIconKey | null> = {
  ubuntu: 'ubuntu',
  debian: 'debian',
  fedora: 'fedora',
  rhel: 'redhat',
  arch: 'arch',
  opensuse: 'opensuse',
  linux: 'linux',
  'windows-11': 'windows',
  'windows-10': 'windows',
  'windows-server': 'windows',
  freebsd: 'freebsd',
  other: null
}

/** The icon a machine made from a system preset shows, as the orchestrator derives it from libosinfo. */
export const machineIconFor = (preset: VirtualMachineOsPresetId) => presetIcons[preset]

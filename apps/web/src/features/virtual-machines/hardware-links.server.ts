import { unstable_rethrow } from 'next/navigation'
import { readNetworks, readStoragePools, readVolumes } from '@/server/orchestrator/virtual-machines/reads'
import { machineHardwareLinks, noHardwareLinks, type MachineHardwareLinks } from './admin/hardware-links'
import type { VirtualMachineDetailRead } from '@/shared/contracts/virtual-machines'

/**
 * Links from a machine's disks and networks to their administration pages. Administrators only: others, and any
 * failed read, get no links, so the hardware stays plain text.
 */
export const loadMachineHardwareLinks = async (
  machine: VirtualMachineDetailRead['machine']
): Promise<MachineHardwareLinks> => {
  if (!machine.disks && !machine.interfaces) return noHardwareLinks
  try {
    const [pools, networks] = await Promise.all([readStoragePools(machine.hostId), readNetworks(machine.hostId)])
    // Only pools that hold a disk by path need their volumes read.
    const volumes = new Map<string, string[]>()
    const candidates = pools.pools.filter(pool =>
      (machine.disks ?? []).some(disk => disk.source?.path && pool.path && disk.source.path.startsWith(pool.path))
    )
    await Promise.all(
      candidates.map(async pool => {
        const list = await readVolumes(machine.hostId, pool.uuid).catch(error => {
          unstable_rethrow(error)
          return null
        })
        if (list)
          volumes.set(
            pool.uuid,
            list.volumes.map(volume => volume.name)
          )
      })
    )
    return machineHardwareLinks(machine, {
      pools: pools.pools,
      networks: networks.networks,
      volumesOf: uuid => volumes.get(uuid)
    })
  } catch (error) {
    unstable_rethrow(error)
    return noHardwareLinks
  }
}

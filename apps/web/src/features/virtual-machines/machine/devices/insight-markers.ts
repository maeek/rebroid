import type {
  VirtualMachineCompatibility,
  VirtualMachinePendingChange,
  VirtualMachinePendingChanges
} from '@/shared/contracts/virtual-machines'

/** The panels of the editor's processor and memory group. */
export type ResourceSection = 'cpu' | 'ram' | 'boot'

type Check = VirtualMachineCompatibility['checks'][number]

/** What the hardware navigation marks on one row or panel. */
export type InsightMarker = {
  /** What the machine gets at its next start for this row, while it runs with something else. */
  pending: VirtualMachinePendingChange | null
  /** Values of this row the host's hypervisor does not support. */
  unsupported: Check[]
}

export type InsightMarkers = {
  /** By device id, as the editor names devices. */
  devices: ReadonlyMap<string, InsightMarker>
  sections: ReadonlyMap<ResourceSection, InsightMarker>
  /** Platform values (machine type, firmware, features) that apply at the next start. */
  platform: VirtualMachinePendingChange | null
  /** Unsupported values the hardware navigation has no row for, such as firmware or launch security. */
  unsupportedElsewhere: Check[]
}

/** The panel that shows an area of the definition. */
export const areaSections: Partial<Record<string, ResourceSection>> = { processor: 'cpu', memory: 'ram', boot: 'boot' }

const settingSections: Partial<Record<string, ResourceSection>> = {
  'setting:cpu': 'cpu',
  'setting:vcpus': 'cpu'
}

const markerIn = <K>(map: Map<K, InsightMarker>, key: K) => {
  let marker = map.get(key)
  if (!marker) {
    marker = { pending: null, unsupported: [] }
    map.set(key, marker)
  }
  return marker
}

/** Where the pending changes and unsupported values of a machine show in the hardware navigation. */
export const insightMarkers = (
  pending: VirtualMachinePendingChanges | undefined,
  compatibility: VirtualMachineCompatibility | undefined
): InsightMarkers => {
  const devices = new Map<string, InsightMarker>()
  const sections = new Map<ResourceSection, InsightMarker>()
  let platform: VirtualMachinePendingChange | null = null
  const unsupportedElsewhere: Check[] = []

  for (const change of pending?.running ? pending.changes : []) {
    if (change.scope === 'device') {
      markerIn(devices, change.id).pending = change
      continue
    }
    const section = change.area ? areaSections[change.area] : undefined
    if (section) markerIn(sections, section).pending = change
    else platform = change
  }

  for (const check of compatibility?.checks ?? []) {
    if (check.status !== 'unsupported') continue
    const section = settingSections[check.subject]
    if (section) markerIn(sections, section).unsupported.push(check)
    else if (check.subject.startsWith('setting:')) unsupportedElsewhere.push(check)
    else markerIn(devices, check.subject).unsupported.push(check)
  }

  return { devices, sections, platform, unsupportedElsewhere }
}

/** How many pending changes the machine has: zero while it is stopped. */
export const pendingCount = (pending: VirtualMachinePendingChanges | undefined) =>
  pending?.running ? pending.changes.length : 0

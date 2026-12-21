import type { VirtualMachineHealth, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

export type HealthTone = 'danger' | 'warning' | 'info' | 'success'

/** The kinds of finding the health view explains, each with its own message. */
export type HealthFindingKind =
  | 'stopped'
  | 'healthy'
  | 'ioPaused'
  | 'crashed'
  | 'watchdog'
  | 'diskError'
  | 'diskFull'
  | 'memoryLow'
  | 'pending'
  | 'tainted'
  | 'deprecated'

export type HealthFinding = {
  id: string
  kind: HealthFindingKind
  tone: HealthTone
  /** Values for the message: a disk target or a percentage as text, a count as a number for its plural. */
  values: Record<string, string | number>
}

/** Below this share of the guest's memory left usable, the health view warns. */
export const lowMemoryShare = 0.1

const toneOrder: HealthTone[] = ['danger', 'warning', 'info', 'success']

/** The share of its memory the guest can still use, or null when it does not report both figures. */
export const usableMemoryShare = (memory: VirtualMachineHealth['memory']) => {
  if (!memory || memory.usableBytes === null || !memory.availableBytes) return null
  return Math.min(1, Math.max(0, memory.usableBytes / memory.availableBytes))
}

/**
 * What needs attention on a machine, worst first: how it stopped or paused, disk errors, memory pressure, the
 * hypervisor's warnings and changes waiting for the next start. A running machine with nothing to report is healthy.
 */
export const healthFindings = (
  machine: Pick<VirtualMachineSummary, 'state' | 'stateReason'>,
  health: VirtualMachineHealth | undefined
): HealthFinding[] => {
  const findings: HealthFinding[] = []
  const { state, stateReason } = machine

  if (state === 'paused' && stateReason === 'io-error') {
    findings.push({ id: 'state', kind: 'ioPaused', tone: 'danger', values: {} })
  } else if (state === 'paused' && stateReason === 'watchdog') {
    findings.push({ id: 'state', kind: 'watchdog', tone: 'warning', values: {} })
  } else if (state === 'crashed' || stateReason === 'crashed' || stateReason === 'panicked') {
    findings.push({ id: 'state', kind: 'crashed', tone: 'danger', values: {} })
  }

  for (const disk of health?.disks ?? []) {
    if (disk.error === 'no-space') {
      findings.push({ id: `disk:${disk.target}`, kind: 'diskFull', tone: 'danger', values: { disk: disk.target } })
    } else if (disk.error === 'unspecified') {
      findings.push({ id: `disk:${disk.target}`, kind: 'diskError', tone: 'danger', values: { disk: disk.target } })
    }
  }

  const usable = usableMemoryShare(health?.memory ?? null)
  if (usable !== null && usable < lowMemoryShare) {
    findings.push({
      id: 'memory',
      kind: 'memoryLow',
      tone: 'warning',
      values: { percent: String(Math.round(usable * 100)) }
    })
  }

  const tainting = health?.messages.filter(message => message.kind === 'tainting').length ?? 0
  if (tainting > 0) findings.push({ id: 'tainted', kind: 'tainted', tone: 'warning', values: { count: tainting } })
  const deprecations = health?.messages.filter(message => message.kind === 'deprecation').length ?? 0
  if (deprecations > 0) {
    findings.push({ id: 'deprecated', kind: 'deprecated', tone: 'info', values: { count: deprecations } })
  }

  if (health && health.pendingChanges > 0) {
    findings.push({ id: 'pending', kind: 'pending', tone: 'info', values: { count: health.pendingChanges } })
  }

  if (findings.length === 0) {
    const running = health ? health.running : state === 'running'
    findings.push(
      running
        ? { id: 'healthy', kind: 'healthy', tone: 'success', values: {} }
        : { id: 'stopped', kind: 'stopped', tone: 'info', values: {} }
    )
  }
  return findings.sort((a, b) => toneOrder.indexOf(a.tone) - toneOrder.indexOf(b.tone))
}

/** The share of a filesystem or disk in use, or null without both figures. */
export const usedShare = (used: number | null, total: number | null) => {
  if (used === null || !total) return null
  return Math.min(1, Math.max(0, used / total))
}

/**
 * The share of a disk's size its image takes on the host, or null without both figures or when the image takes more
 * than the disk's size: a copy-on-write image with internal snapshots or metadata can, and a meter of it would read
 * as full.
 */
export const hostDiskShare = (allocated: number | null, capacity: number | null) => {
  if (allocated === null || !capacity || allocated > capacity) return null
  return Math.max(0, allocated / capacity)
}

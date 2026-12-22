import type {
  VirtualMachineTuning,
  VirtualMachineTuningChange,
  VirtualMachineTuningScope
} from '@/shared/contracts/virtual-machines'

type Tuning = VirtualMachineTuning
type Side = 'live' | 'config'
type Pair<T> = { live: T | null; config: T | null }

export type BandwidthDraft = { average: number; peak: number; burst: number } | null
export type LifecycleAction = NonNullable<NonNullable<Tuning['lifecycle']['live']>['onCrash']>
export type NumaMode = NonNullable<NonNullable<Tuning['numa']['live']>['mode']>

export const memoryLimitKeys = ['hardLimitKib', 'softLimitKib', 'swapHardLimitKib'] as const
type MemoryLimitKey = (typeof memoryLimitKeys)[number]

export const lifecycleEvents = ['poweroff', 'reboot', 'crash'] as const
type LifecycleEvent = (typeof lifecycleEvents)[number]

/** Every value the tuning editor changes, as one plain object so a draft can be compared with what was read. */
export type TuningDraft = {
  vcpus: number | null
  /** Host CPUs of each virtual CPU, by vCPU number. An empty list means any CPU. */
  vcpuPins: Record<number, number[]>
  emulatorPin: number[]
  iothreadPins: Record<number, number[]>
  iothreads: number[]
  memoryKib: number | null
  memoryStatsPeriod: number | null
  cpuShares: number | null
  /** The vCPU quota as a share of one host CPU, in percent; null is no limit. */
  vcpuCapPercent: number | null
  memoryLimits: Record<MemoryLimitKey, number | null>
  numaMode: NumaMode | null
  numaNodes: number[]
  interfaces: Record<string, { inbound: BandwidthDraft; outbound: BandwidthDraft }>
  lifecycle: Record<LifecycleEvent, LifecycleAction | null>
}

/** The side of each pair that a scope shows: the running values when it changes the running machine. */
export const sideOf = (scope: VirtualMachineTuningScope, tuning: Tuning): Side => {
  if (scope === 'config') return 'config'
  return tuning.running ? 'live' : 'config'
}

const pick = <T>(pair: Pair<T>, side: Side): T | null => pair[side] ?? null

/**
 * Where the hardware editor applies tuning: a running machine now and from its next start, a stopped one from its
 * next start. Disk limits are not tuned here: the disk's own settings hold them.
 */
export const tuningScopeOf = (tuning: Pick<Tuning, 'running' | 'persistent'>): VirtualMachineTuningScope => {
  if (!tuning.running) return 'config'
  return tuning.persistent ? 'both' : 'live'
}

const DEFAULT_PERIOD = 100_000

/** The vCPU quota as percent of one CPU, from the scheduler's period and quota; null without a limit. */
const capPercentOf = (parameters: Record<string, number | undefined> | null): number | null => {
  const quota = parameters?.vcpuQuota
  if (quota === undefined || quota <= 0) return null
  const period = parameters?.vcpuPeriod && parameters.vcpuPeriod > 0 ? parameters.vcpuPeriod : DEFAULT_PERIOD
  return Math.round((quota / period) * 100)
}

const sorted = (values: readonly number[]) => [...values].sort((a, b) => a - b)

export const draftOf = (tuning: Tuning, side: Side): TuningDraft => {
  const pins = pick(tuning.vcpuPins, side) ?? []
  const iothreads = pick(tuning.iothreads, side) ?? []
  const limits = pick(tuning.memoryLimits, side) ?? {}
  const numa = pick(tuning.numa, side)
  const lifecycle = pick(tuning.lifecycle, side)
  const schedulerParameters = tuning.scheduler ? pick(tuning.scheduler.parameters, side) : null
  return {
    vcpus: pick(tuning.vcpus, side)?.current ?? null,
    vcpuPins: Object.fromEntries(pins.map(pin => [pin.vcpu, sorted(pin.cpus)])),
    emulatorPin: sorted(pick(tuning.emulatorPin, side) ?? []),
    iothreadPins: Object.fromEntries(iothreads.map(pin => [pin.id, sorted(pin.cpus)])),
    iothreads: sorted(iothreads.map(pin => pin.id)),
    memoryKib: pick(tuning.balloon, side)?.currentKib ?? null,
    memoryStatsPeriod: pick(tuning.memoryStatsPeriod, side),
    // libvirt reports 0 for a weight that is not set.
    cpuShares: schedulerParameters?.cpuShares || null,
    vcpuCapPercent: capPercentOf(schedulerParameters),
    memoryLimits: {
      hardLimitKib: limits.hardLimitKib ?? null,
      softLimitKib: limits.softLimitKib ?? null,
      swapHardLimitKib: limits.swapHardLimitKib ?? null
    },
    numaMode: numa?.mode ?? null,
    numaNodes: sorted(numa?.nodeset ?? []),
    interfaces: Object.fromEntries(
      tuning.interfaces.map(nic => {
        const bandwidth = pick(nic.bandwidth, side)
        const limit = (value: NonNullable<typeof bandwidth>['inbound'] | undefined): BandwidthDraft =>
          value ? { average: value.average, peak: value.peak, burst: value.burst } : null
        return [nic.mac, { inbound: limit(bandwidth?.inbound), outbound: limit(bandwidth?.outbound) }]
      })
    ),
    lifecycle: {
      poweroff: lifecycle?.onPoweroff ?? null,
      reboot: lifecycle?.onReboot ?? null,
      crash: lifecycle?.onCrash ?? null
    }
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Every host CPU, for a pin that means "any CPU". */
const allCpus = (tuning: Tuning) => Array.from({ length: tuning.host.cpuCount }, (_, cpu) => cpu)

/** An empty pin is no pinning: libvirt takes it as every host CPU. */
const pinOf = (cpus: number[], tuning: Tuning) => (cpus.length ? cpus : allCpus(tuning))

/**
 * The change that turns `saved` into `draft` in `scope`. Only the parts that differ are sent, so a change made by
 * someone else to another part is kept.
 */
export const changeOf = (
  tuning: Tuning,
  saved: TuningDraft,
  draft: TuningDraft,
  scope: VirtualMachineTuningScope
): VirtualMachineTuningChange => {
  const change: VirtualMachineTuningChange = { scope }
  if (draft.vcpus !== null && draft.vcpus !== saved.vcpus) change.vcpus = draft.vcpus
  const vcpuPins = Object.entries(draft.vcpuPins)
    .filter(([vcpu, cpus]) => !same(cpus, saved.vcpuPins[Number(vcpu)] ?? []))
    .map(([vcpu, cpus]) => ({ vcpu: Number(vcpu), cpus: pinOf(cpus, tuning) }))
  if (vcpuPins.length) change.vcpuPins = vcpuPins
  if (!same(draft.emulatorPin, saved.emulatorPin)) change.emulatorPin = pinOf(draft.emulatorPin, tuning)
  const added = draft.iothreads.filter(id => !saved.iothreads.includes(id))
  const removed = saved.iothreads.filter(id => !draft.iothreads.includes(id))
  if (added.length) change.addIothreads = added
  if (removed.length) change.removeIothreads = removed
  const iothreadPins = draft.iothreads
    .filter(id => !same(draft.iothreadPins[id] ?? [], saved.iothreadPins[id] ?? []))
    .map(id => ({ id, cpus: pinOf(draft.iothreadPins[id] ?? [], tuning) }))
  if (iothreadPins.length) change.iothreadPins = iothreadPins
  if (draft.memoryKib !== null && draft.memoryKib !== saved.memoryKib) change.memoryKib = draft.memoryKib
  if (draft.memoryStatsPeriod !== null && draft.memoryStatsPeriod !== saved.memoryStatsPeriod) {
    change.memoryStatsPeriod = draft.memoryStatsPeriod
  }
  const scheduler: Record<string, number> = {}
  if (draft.cpuShares !== null && draft.cpuShares !== saved.cpuShares) scheduler.cpuShares = draft.cpuShares
  if (draft.vcpuCapPercent !== saved.vcpuCapPercent) {
    scheduler.vcpuPeriod = DEFAULT_PERIOD
    scheduler.vcpuQuota = draft.vcpuCapPercent === null ? -1 : Math.round((draft.vcpuCapPercent / 100) * DEFAULT_PERIOD)
  }
  if (Object.keys(scheduler).length) change.scheduler = scheduler
  const memoryLimits = Object.fromEntries(
    Object.entries(draft.memoryLimits).filter(([key, value]) => value !== saved.memoryLimits[key as MemoryLimitKey])
  )
  if (Object.keys(memoryLimits).length) change.memoryLimits = memoryLimits
  if (draft.numaMode !== saved.numaMode || !same(draft.numaNodes, saved.numaNodes)) {
    change.numa = {
      ...(draft.numaMode && draft.numaMode !== saved.numaMode ? { mode: draft.numaMode } : {}),
      ...(draft.numaNodes.length && !same(draft.numaNodes, saved.numaNodes) ? { nodeset: draft.numaNodes } : {})
    }
    if (Object.keys(change.numa).length === 0) delete change.numa
  }
  const interfaces = Object.entries(draft.interfaces).flatMap(([mac, next]) => {
    const before = saved.interfaces[mac]
    const entry: NonNullable<VirtualMachineTuningChange['interfaces']>[number] = { mac }
    if (!same(next.inbound, before?.inbound ?? null)) entry.inbound = next.inbound
    if (!same(next.outbound, before?.outbound ?? null)) entry.outbound = next.outbound
    return 'inbound' in entry || 'outbound' in entry ? [entry] : []
  })
  if (interfaces.length) change.interfaces = interfaces
  const lifecycle = Object.fromEntries(
    lifecycleEvents.flatMap(event => {
      const action = draft.lifecycle[event]
      return action && action !== saved.lifecycle[event] ? [[event, action]] : []
    })
  )
  if (Object.keys(lifecycle).length) change.lifecycle = lifecycle
  return change
}

type Range = { min: number; max: number }

const UINT_MAX = 4_294_967_295

/** What the number fields of the tuning editor take, in the unit they show: memory limits in MiB. */
export const tuningRanges = {
  /** cgroup v1 takes 2 to 262,144 and v2 1 to 10,000. The host does not say which it has, so it refuses the rest. */
  cpuShares: { min: 1, max: 262_144 },
  vcpuCapPercent: { min: 1, max: 100 },
  memoryLimitMiB: { min: 1, max: Math.floor((Number.MAX_SAFE_INTEGER - 1) / 1024) },
  memoryStatsPeriod: { min: 0, max: 2_147_483_647 },
  average: { min: 1, max: UINT_MAX },
  peak: { min: 0, max: UINT_MAX },
  burst: { min: 0, max: UINT_MAX }
} as const satisfies Record<string, Range>

/** Why the draft cannot be applied, by field: the range a number is outside of, or that no NUMA node is chosen. */
export type TuningProblems = Record<string, Range | 'no-nodes'>

/** The key in `TuningProblems` of a rate limit of an interface. */
export const rateKey = (mac: string, direction: 'inbound' | 'outbound', part: 'average' | 'peak' | 'burst') =>
  `interfaces.${mac}.${direction}.${part}`

/**
 * What is wrong with the values the draft changes. A value the machine already has is left alone, even one this editor
 * would not take. The CPU weight and the NUMA nodes can be changed but not taken away again, so clearing them is a
 * problem and not a change.
 */
export const tuningProblems = (saved: TuningDraft, draft: TuningDraft): TuningProblems => {
  const problems: TuningProblems = {}
  const check = (key: string, before: number | null | undefined, value: number | null, range: Range) => {
    if (value === (before ?? null)) return
    if (value === null || !Number.isSafeInteger(value) || value < range.min || value > range.max) problems[key] = range
  }
  check('cpuShares', saved.cpuShares, draft.cpuShares, tuningRanges.cpuShares)
  if (draft.vcpuCapPercent !== null)
    check('vcpuCapPercent', saved.vcpuCapPercent, draft.vcpuCapPercent, tuningRanges.vcpuCapPercent)
  for (const key of memoryLimitKeys) {
    const kib = draft.memoryLimits[key]
    if (kib === null || kib === saved.memoryLimits[key]) continue
    check(`memoryLimits.${key}`, null, kib / 1024, tuningRanges.memoryLimitMiB)
  }
  check('memoryStatsPeriod', saved.memoryStatsPeriod, draft.memoryStatsPeriod, tuningRanges.memoryStatsPeriod)
  if (saved.numaNodes.length > 0 && draft.numaNodes.length === 0) problems.numaNodes = 'no-nodes'
  for (const [mac, next] of Object.entries(draft.interfaces)) {
    for (const direction of ['inbound', 'outbound'] as const) {
      const rate = next[direction]
      if (!rate) continue
      for (const part of ['average', 'peak', 'burst'] as const) {
        check(rateKey(mac, direction, part), saved.interfaces[mac]?.[direction]?.[part], rate[part], tuningRanges[part])
      }
    }
  }
  return problems
}

/** Where the fields with a problem are: the processor and memory panels, and interfaces by MAC address in lower case. */
export const problemPlaces = (problems: TuningProblems) => {
  const keys = Object.keys(problems)
  const macs = keys.filter(key => key.startsWith('interfaces.')).map(key => key.split('.')[1].toLowerCase())
  const cpu = keys.some(key => key === 'cpuShares' || key === 'vcpuCapPercent')
  const ram = keys.some(key => key.startsWith('memory') || key === 'numaNodes')
  return { cpu, ram, macs: new Set(macs) }
}

/** How many edits the draft has that no change can express: a cleared CPU weight or NUMA nodes. */
export const clearedCount = (draft: TuningDraft, problems: TuningProblems) =>
  Number(draft.cpuShares === null && 'cpuShares' in problems) + Number('numaNodes' in problems)

/** How many parts a change has, for the unsaved changes bar. */
export const changeSize = (change: VirtualMachineTuningChange) =>
  Object.entries(change).reduce((total, [key, value]) => {
    if (key === 'scope') return total
    if (Array.isArray(value)) return total + value.length
    if (value && typeof value === 'object') return total + Object.keys(value).length
    return total + 1
  }, 0)

/** A compact CPU list, as `virsh` writes it: `0-3,8,10-11`. */
export const cpuListText = (cpus: readonly number[]) => {
  const parts: string[] = []
  let start: number | null = null
  let previous: number | null = null
  for (const cpu of [...cpus].sort((a, b) => a - b)) {
    if (start === null) start = cpu
    else if (previous !== null && cpu !== previous + 1) {
      parts.push(start === previous ? `${start}` : `${start}-${previous}`)
      start = cpu
    }
    previous = cpu
  }
  if (start !== null && previous !== null) parts.push(start === previous ? `${start}` : `${start}-${previous}`)
  return parts.join(',')
}

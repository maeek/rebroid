import { pulseLimits } from '@rebroid/core/virtual-machines/limits'
import { sendBff } from '@/lib/http/bff'
import { emptyPulseHistory, freshPulse, mergePulse, type MachinePulseHistory } from './machine-pulse-history'
import type { VirtualMachinePulses, VirtualMachinePulsesRequest } from '@/shared/contracts/virtual-machines'

const intervalMs = 5_000
/** Rows that scroll into view together share one read. */
const gatherMs = 150
/** More rows on screen than one read takes are read in turns. */
const { maxMachines: maxMachinesPerRead, maxHosts: maxHostsPerRead } = pulseLimits
/** A chart whose newest point is older than this asks for the stored points again. */
const staleMs = 3 * intervalMs
/** Histories kept for rows that scrolled away, so they come back drawn. */
const maxKept = 400
const storageKey = 'rebroid.pulses.v1'
const pulsesUrl = '/api/bff/virtual-machines/pulses'

/** A machine's key in the store. */
export const pulseKey = (hostId: string, uuid: string) => `m:${hostId}/${uuid}`
/** A host's key in the store. */
export const hostPulseKey = (hostId: string) => `h:${hostId}`

type Fetch = (body: VirtualMachinePulsesRequest, signal: AbortSignal) => Promise<VirtualMachinePulses>

const browserStorage = () => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

/**
 * CPU and memory of the machine and host rows on screen. Rows say when they are visible; one timer reads every visible
 * machine and host in a single request every five seconds, never two at once, and stops while the tab is hidden or no
 * row is visible. The orchestrator keeps the last two minutes, so a chart new to the page asks for them once and then
 * only for the newest point. What was drawn is kept for the tab in sessionStorage, so a reload draws at once.
 */
export class MachinePulseStore {
  readonly #watched = new Map<string, number>()
  #histories: Map<string, MachinePulseHistory> | null = null
  readonly #listeners = new Map<string, Set<() => void>>()
  #timer: ReturnType<typeof setTimeout> | null = null
  #dueAt = 0
  #reading: AbortController | null = null
  #cursor = 0
  #failures = 0
  #pageBound = false

  constructor(
    private readonly fetchPulses: Fetch = (body, signal) =>
      sendBff<VirtualMachinePulses>(pulsesUrl, body, 'POST', signal),
    private readonly isHidden: () => boolean = () => typeof document !== 'undefined' && document.hidden,
    private readonly storage: () => Storage | null = browserStorage
  ) {}

  /** Marks a machine or host as on screen until the returned function runs. */
  watch(key: string) {
    this.#bindPage()
    this.#watched.set(key, (this.#watched.get(key) ?? 0) + 1)
    // A chart with nothing drawn is read soon, with the other rows that appeared with it.
    this.#schedule(this.get(key).points.length ? intervalMs : gatherMs)
    return () => {
      const count = (this.#watched.get(key) ?? 1) - 1
      if (count > 0) this.#watched.set(key, count)
      else this.#watched.delete(key)
      if (this.#watched.size === 0) this.#stop()
    }
  }

  subscribe(key: string, listener: () => void) {
    let set = this.#listeners.get(key)
    if (!set) this.#listeners.set(key, (set = new Set()))
    set.add(listener)
    return () => {
      set.delete(listener)
      if (set.size === 0) this.#listeners.delete(key)
    }
  }

  get(key: string): MachinePulseHistory {
    return this.#map().get(key) ?? emptyPulseHistory
  }

  /** Whether the last read failed, so charts still waiting for points can say so. */
  get failing() {
    return this.#failures > 0
  }

  /** Writes what is drawn to sessionStorage; runs when the page is hidden or left, not on every read. */
  save() {
    const histories = this.#histories
    const storage = this.storage()
    if (!histories || !storage) return
    try {
      storage.setItem(storageKey, JSON.stringify([...histories]))
    } catch {
      // A full or blocked storage only costs the next reload its head start.
    }
  }

  #map() {
    if (this.#histories) return this.#histories
    const histories = new Map<string, MachinePulseHistory>()
    this.#histories = histories
    try {
      const saved = this.storage()?.getItem(storageKey)
      const entries = saved ? (JSON.parse(saved) as [string, MachinePulseHistory][]) : []
      const now = Date.now()
      for (const [key, history] of entries) {
        const fresh = freshPulse(history, now)
        if (fresh.points.length) histories.set(key, fresh)
      }
    } catch {
      // A damaged entry is dropped; the orchestrator sends the points again.
    }
    return histories
  }

  #setFailures(count: number) {
    const changed = count > 0 !== this.#failures > 0
    this.#failures = count
    if (!changed) return
    for (const set of this.#listeners.values()) for (const listener of set) listener()
  }

  #schedule(delay: number) {
    if (this.#reading || this.#watched.size === 0 || this.isHidden()) return
    const dueAt = Date.now() + delay
    if (this.#timer && this.#dueAt <= dueAt) return
    if (this.#timer) clearTimeout(this.#timer)
    this.#dueAt = dueAt
    this.#timer = setTimeout(() => void this.#read(), delay)
  }

  #stop() {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
    this.#reading?.abort()
    this.#reading = null
  }

  #bindPage() {
    if (this.#pageBound || typeof document === 'undefined') return
    this.#pageBound = true
    document.addEventListener('visibilitychange', () => {
      if (this.isHidden()) {
        this.#stop()
        this.save()
      } else this.#schedule(0)
    })
    window.addEventListener('pagehide', () => this.save())
  }

  /** The next request: every watched key, in turns when there are more than one read takes. */
  #request(): VirtualMachinePulsesRequest {
    const now = Date.now()
    const wantsHistory = (key: string) => {
      const last = this.get(key).points.at(-1)
      return !last || now - last.at > staleMs
    }
    const machines: VirtualMachinePulsesRequest['machines'] = []
    const hosts: NonNullable<VirtualMachinePulsesRequest['hosts']> = []
    const keys = [...this.#watched.keys()]
    const start = keys.length > maxMachinesPerRead ? this.#cursor % keys.length : 0
    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[(start + index) % keys.length] ?? ''
      const history = wantsHistory(key) || undefined
      if (key.startsWith('h:') && hosts.length < maxHostsPerRead) hosts.push({ hostId: key.slice(2), history })
      else if (key.startsWith('m:') && machines.length < maxMachinesPerRead) {
        const slash = key.lastIndexOf('/')
        machines.push({ hostId: key.slice(2, slash), uuid: key.slice(slash + 1), history })
      }
    }
    this.#cursor = start + machines.length
    return hosts.length ? { machines, hosts } : { machines }
  }

  async #read() {
    this.#timer = null
    if (this.#watched.size === 0 || this.isHidden()) return
    const reading = new AbortController()
    this.#reading = reading
    try {
      const response = await this.fetchPulses(this.#request(), reading.signal)
      this.#setFailures(0)
      for (const pulse of response.machines) this.#record(pulseKey(pulse.hostId, pulse.uuid), pulse)
      for (const pulse of response.hosts) this.#record(hostPulseKey(pulse.hostId), pulse)
    } catch {
      if (reading.signal.aborted) return
      this.#setFailures(this.#failures + 1)
    } finally {
      if (this.#reading === reading) this.#reading = null
    }
    // Back off while reads fail, up to a minute.
    this.#schedule(Math.min(60_000, intervalMs * 2 ** this.#failures))
  }

  #record(key: string, pulse: VirtualMachinePulses['machines'][number] | VirtualMachinePulses['hosts'][number]) {
    const histories = this.#map()
    const previous = histories.get(key) ?? emptyPulseHistory
    const next = mergePulse(previous, pulse)
    if (next === previous) return
    histories.delete(key)
    histories.set(key, next)
    if (histories.size > maxKept) {
      const oldest = histories.keys().next().value
      if (oldest !== undefined && !this.#watched.has(oldest)) histories.delete(oldest)
    }
    for (const listener of this.#listeners.get(key) ?? []) listener()
  }
}

export const machinePulseStore = new MachinePulseStore()

import { execFile } from 'node:child_process'
import os from 'node:os'
import type { SystemStats } from '@/shared/contracts/system-stats'

type CpuTimes = ReturnType<typeof os.cpus>[number]['times']

interface SystemStatsSampler {
  previousCpuTimes?: CpuTimes[]
  samples: [Date, number][]
  interval?: ReturnType<typeof setInterval>
  /** macOS only: free plus reclaimable memory, read from vm_stat. */
  darwinAvailableBytes?: number
  ticks?: number
  /** The current module's sampling step; the timer calls whatever is here. */
  run?: () => void
  delegating?: boolean
}

declare global {
  // Keep one sampler across Next dev module reloads.
  var __rebroidSystemStatsSampler: SystemStatsSampler | undefined
}

const sampler = (globalThis.__rebroidSystemStatsSampler ??= {
  samples: []
})

function totalCpuTicks(times: CpuTimes) {
  return times.user + times.nice + times.sys + times.idle + times.irq
}

function sampleCpuUsage() {
  const currentCpuTimes = os.cpus().map(cpu => cpu.times)
  const previousCpuTimes = sampler.previousCpuTimes
  sampler.previousCpuTimes = currentCpuTimes

  if (!previousCpuTimes) {
    return
  }

  let totalPreviousIdle = 0
  let totalPreviousTick = 0
  let totalCurrentIdle = 0
  let totalCurrentTick = 0

  previousCpuTimes.forEach((previous, index) => {
    const current = currentCpuTimes[index]

    if (!current) {
      return
    }

    totalPreviousIdle += previous.idle
    totalPreviousTick += totalCpuTicks(previous)
    totalCurrentIdle += current.idle
    totalCurrentTick += totalCpuTicks(current)
  })

  const idleDifference = totalCurrentIdle - totalPreviousIdle
  const totalDifference = totalCurrentTick - totalPreviousTick

  if (totalDifference <= 0) {
    return
  }

  const cpuUsage = (1 - idleDifference / totalDifference) * 100

  sampler.samples.push([new Date(), +cpuUsage.toFixed(2)])

  if (sampler.samples.length > 50) {
    sampler.samples.shift()
  }
}

/**
 * On macOS, os.freemem() counts only untouched pages, so a healthy Mac looks
 * almost full. Available memory there is free + inactive + speculative +
 * purgeable pages. On Linux, os.freemem() already reports MemAvailable.
 */
export function parseVmStat(output: string) {
  const pageSize = Number(/page size of (\d+) bytes/.exec(output)?.[1])
  if (!Number.isFinite(pageSize) || pageSize <= 0) return undefined
  const pages = (label: string) => Number(new RegExp(`^Pages ${label}:\\s+(\\d+)`, 'm').exec(output)?.[1] ?? 0)
  return (pages('free') + pages('inactive') + pages('speculative') + pages('purgeable')) * pageSize
}

function sampleDarwinMemory() {
  execFile('vm_stat', { timeout: 2000 }, (error, stdout) => {
    if (error) return
    const available = parseVmStat(stdout)
    if (available !== undefined) sampler.darwinAvailableBytes = available
  })
}

function sample() {
  sampleCpuUsage()
  const tick = (sampler.ticks = (sampler.ticks ?? 0) + 1)
  if (process.platform === 'darwin' && tick % 5 === 1) sampleDarwinMemory()
}

// Dev reloads re-run this module; keep one timer but always run the latest code.
sampler.run = sample
if (!sampler.delegating) {
  if (sampler.interval) clearInterval(sampler.interval)
  sample()
  sampler.interval = setInterval(() => sampler.run?.(), 1000)
  sampler.interval.unref?.()
  sampler.delegating = true
}

export function getSystemStats(): SystemStats {
  const cpus = os.cpus()
  const totalMemoryBytes = os.totalmem()
  const freeMemoryBytes = os.freemem()
  const darwinAvailable = process.platform === 'darwin' ? sampler.darwinAvailableBytes : undefined
  return {
    hostname: os.hostname(),
    platform: os.platform(),
    architecture: os.arch(),
    cpu: cpus[0]?.model ?? 'Unavailable',
    cpuCores: cpus.length,
    cpuUsagePercent: sampler.samples.at(-1)?.[1] ?? null,
    loadAverage: Number(os.loadavg()[0].toFixed(2)),
    totalMemoryBytes,
    availableMemoryBytes: Math.min(darwinAvailable ?? freeMemoryBytes, totalMemoryBytes),
    uptimeSeconds: Math.floor(os.uptime()),
    osRelease: os.release(),
    nodeVersion: process.versions.node,
    rebroidVersion: process.env.REBROID_VERSION?.trim() || 'dev',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    addresses: Object.entries(os.networkInterfaces()).flatMap(([name, entries]) =>
      (entries ?? [])
        .filter(entry => !entry.internal && !entry.address.startsWith('fe80:'))
        .map(entry => ({ name, address: entry.address, cidr: entry.cidr, family: entry.family }))
    ),
    cpuHistory: sampler.samples.map(([time, percent]) => [time.toISOString(), percent])
  }
}

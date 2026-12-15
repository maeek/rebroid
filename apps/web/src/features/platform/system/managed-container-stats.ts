import type { Formatters } from '@/lib/formatters'
import type { SystemResources } from '@/shared/contracts/system-resources'
import type { useTranslations } from 'next-intl'

export type ManagedStatsTranslator = ReturnType<typeof useTranslations<'platformSystem.managedStats'>>

/** The managed containers' CPU and memory, or a placeholder while loading or when no sample was collected. */
export const managedContainerStats = (
  resources: SystemResources | undefined,
  t: ManagedStatsTranslator,
  formatters: Formatters
) => {
  const running = resources?.containersRunning ?? 0
  const sampled = resources?.containerStatsSampled ?? running
  const coverage = sampled < running ? t('coverage', { sampled, running }) : null
  const missing = running > 0 && sampled === 0
  const usable = resources && !missing
  const placeholder = resources ? t('unavailable') : t('loading')
  return {
    coverage,
    cpu: usable ? t('cpuPercent', { percent: resources.managedContainersCpuUsagePercent }) : placeholder,
    memory: usable ? formatters.bytes(resources.managedContainersMemoryUsageBytes) : placeholder
  }
}

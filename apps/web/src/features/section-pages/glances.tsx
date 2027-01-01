import { Suspense, type ReactNode } from 'react'
import { unstable_rethrow } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import 'server-only'
import { requireAdmin } from '@/server/auth/authorization'
import { readUsersFile } from '@/server/auth/user-store'
import { loadBackupsOverview } from '@/server/backups/backups-service'
import { logger } from '@/server/observability/logger'
import { readOpenAlerts } from '@/server/orchestrator/alerts/reads'
import { readBusyMachines } from '@/server/orchestrator/automations/busy-machines-query'
import { readWorkspaceRegistries, readWorkspaceTemplates } from '@/server/orchestrator/container-workspaces/reads'
import { orchestratorEgressGatewaysClient } from '@/server/orchestrator/egress-gateways/client'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { getOrchestratorPageHealth } from '@/server/orchestrator/orchestrator-page-read'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import { orchestratorSecurityAuditClient } from '@/server/orchestrator/security-audit/client'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { readMachineTemplates } from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { readHosts, readMachines, readNetworks, readStoragePools } from '@/server/orchestrator/virtual-machines/reads'
import { listAuditEvents } from '@/server/persistence/audit-repository'
import { readStorage } from '@/server/platform/storage'
import { failingServices } from '@/shared/model/diagnostics/service-health'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { virtualMachineRef } from '@/shared/model/workflows/machine-refs'
import { runMachine, workflowMachineKey } from '@/shared/model/workflows/workflow-machine'
import {
  BackupsGlance,
  Glance,
  GlancePlaceholder,
  HealthGlance,
  MaintenanceGlance,
  SecurityAuditGlance,
  SpaceGlance
} from './glance'
import {
  backupsAtAGlance,
  fullest,
  inventoryAtAGlance,
  machinesAtAGlance,
  mainModel,
  maintenanceAtAGlance
} from './glance-facts'
import type { HostReadStatus, VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type { AppPath } from '@/shared/navigation/pages'

const texts = () => getTranslations('sectionGlances')

const serviceGlance = async (service: 'display' | 'firewall' | 'ocr') => {
  const { services } = await getOrchestratorPageHealth()
  return <HealthGlance status={services[service].status} />
}

/** Nothing is known but that agents are away. */
const AwayGlance = ({ text }: { text: string }) => (
  <Glance
    value={text}
    tone='warning'
  />
)

/** How many virtual machines a run uses. Nobody misses it when it cannot be read. */
const countBusyMachines = async ({ machines }: VirtualMachineList) => {
  try {
    const busy = new Set((await readBusyMachines()).map(machine => workflowMachineKey(runMachine(machine))))
    return machines.filter(machine => busy.has(workflowMachineKey(virtualMachineRef(machine)))).length
  } catch (error) {
    unstable_rethrow(error)
    return 0
  }
}

/** The lists of every agent that is on. One that fails counts as away and leaves the others. */
const readEveryHost = async <List extends { host: HostReadStatus }>(read: (hostId: string) => Promise<List>) => {
  const hosts = (await readHosts()).filter(host => host.state.state !== 'disabled')
  const reads = await Promise.allSettled(hosts.map(host => read(host.id)))
  return inventoryAtAGlance(reads.map(result => (result.status === 'fulfilled' ? result.value : null)))
}

/**
 * What each page says about itself on the page that lists it. One without an entry has nothing worth a glance, and
 * one with nothing to report, such as no alerts, says nothing.
 */
const glances: Partial<Record<AppPath, () => Promise<ReactNode>>> = {
  '/admin/system/health': async () => {
    const health = await getOrchestratorPageHealth()
    if (!health.services.orchestrator.ok) return <HealthGlance status='offline' />
    return (
      <HealthGlance
        status={health.ok ? 'healthy' : 'degraded'}
        problems={health.ok ? 0 : failingServices(health).length}
      />
    )
  },
  '/admin/system/alerts': async () => {
    const [t, { open }] = await Promise.all([texts(), readOpenAlerts()])
    if (!open.length) return null
    return (
      <Glance
        value={t('alerts.open', { count: open.length })}
        tone='warning'
      />
    )
  },
  '/admin/system/features': async () => {
    const [t, { features }] = await Promise.all([texts(), orchestratorSettingsClient.getFeatures()])
    const failed = features.filter(feature => feature.syncStatus === 'failed').length
    return (
      <Glance
        value={t('features.on', { on: features.filter(feature => feature.effective).length, total: features.length })}
        detail={failed ? t('features.notApplied', { count: failed }) : undefined}
        tone={failed ? 'warning' : undefined}
      />
    )
  },
  '/admin/system/maintenance-tasks': async () => (
    <MaintenanceGlance {...maintenanceAtAGlance(await orchestratorScheduledTasksClient.list())} />
  ),
  '/admin/system/backups': async () => <BackupsGlance {...backupsAtAGlance(await loadBackupsOverview())} />,
  '/admin/system/storage': async () => {
    const disk = fullest((await readStorage()).disks)
    if (!disk) return null
    return (
      <SpaceGlance
        freeBytes={disk.freeBytes}
        totalBytes={disk.totalBytes}
        short={disk.freeBytes < disk.minimumBytes}
      />
    )
  },
  '/admin/integrations/ai-providers': async () => {
    const [t, providers] = await Promise.all([texts(), orchestratorSettingsClient.listAiProviders()])
    const { models, main, billingIssue } = mainModel(providers)
    if (!models) return null
    return (
      <Glance
        value={main?.model ?? t('aiProviders.models', { count: models })}
        detail={billingIssue ? t('aiProviders.billing') : main?.provider}
        tone={billingIssue ? 'warning' : undefined}
      />
    )
  },
  '/admin/integrations/ocr': () => serviceGlance('ocr'),
  '/admin/integrations/assistants': async () => {
    const [t, manifest] = await Promise.all([texts(), loadFeatureFlags()])
    return isFeatureEffective(manifest, 'feature.mcp') ? <Glance value={t('assistants.on')} /> : null
  },
  '/admin/security/users': async () => {
    const [t, { users }] = await Promise.all([texts(), readUsersFile()])
    return <Glance value={t('users.count', { count: users.length })} />
  },
  '/admin/security/groups': async () => {
    const [t, { groups }] = await Promise.all([texts(), readUsersFile()])
    return groups.length ? <Glance value={t('groups.count', { count: groups.length })} /> : null
  },
  '/admin/security/audit-log': async () => {
    const t = await texts()
    const from = new Date(Date.now() - 24 * 60 * 60_000).toISOString()
    const { total, summary } = listAuditEvents({ from }, { pageSize: 1 })
    if (!total) return null
    return (
      <Glance
        value={t('auditLog.recent', { count: total })}
        detail={summary.failure ? t('auditLog.failed', { count: summary.failure }) : undefined}
      />
    )
  },
  '/admin/security/security-audit': async () => {
    const { checks } = await orchestratorSecurityAuditClient.run()
    return <SecurityAuditGlance checks={checks.map(({ status }) => ({ status }))} />
  },
  '/admin/virtual-machines/machines': async () => {
    const [t, list] = await Promise.all([texts(), readMachines()])
    const busy = await countBusyMachines(list)
    const { total, running, attention, away } = machinesAtAGlance(list)
    const awayText = away ? t('agentsAway', { count: away }) : undefined
    if (!total) return awayText ? <AwayGlance text={awayText} /> : null
    const attentionText = attention ? t('machines.attention', { count: attention }) : undefined
    return (
      <Glance
        value={t('machines.running', { running, total })}
        detail={awayText ?? attentionText ?? (busy ? t('machines.busy', { count: busy }) : undefined)}
        tone={away || attention ? 'warning' : undefined}
      />
    )
  },
  '/admin/virtual-machines/networks': async () => {
    const [t, { lists, away }] = await Promise.all([texts(), readEveryHost(readNetworks)])
    const networks = lists.flatMap(list => list.networks)
    const awayText = away ? t('agentsAway', { count: away }) : undefined
    if (!networks.length) return awayText ? <AwayGlance text={awayText} /> : null
    const active = networks.filter(network => network.state === 'active').length
    return (
      <Glance
        value={t('networks.active', { active, total: networks.length })}
        detail={awayText}
        tone={away ? 'warning' : undefined}
      />
    )
  },
  '/admin/virtual-machines/storage-pools': async () => {
    const [t, { lists, away }] = await Promise.all([texts(), readEveryHost(readStoragePools)])
    const pools = lists.flatMap(list => list.pools)
    const broken = pools.filter(({ state }) => state === 'degraded' || state === 'inaccessible').length
    if (broken || away)
      return (
        <Glance
          value={broken ? t('storagePools.problems', { count: broken }) : t('agentsAway', { count: away })}
          tone='warning'
        />
      )
    const pool = fullest(
      pools
        .filter(({ state }) => state === 'running')
        .map(({ name, availableBytes, capacityBytes }) => ({
          name,
          freeBytes: availableBytes,
          totalBytes: capacityBytes
        }))
    )
    if (!pool) return null
    return (
      <SpaceGlance
        freeBytes={pool.freeBytes}
        totalBytes={pool.totalBytes}
        detail={pool.name}
      />
    )
  },
  '/admin/virtual-machines/templates': async () => {
    const [t, { templates }] = await Promise.all([texts(), readMachineTemplates()])
    return templates.length ? <Glance value={t('templates.count', { count: templates.length })} /> : null
  },
  '/admin/workspaces/templates': async () => {
    const [t, { templates }] = await Promise.all([texts(), readWorkspaceTemplates()])
    return templates.length ? <Glance value={t('workspaces.count', { count: templates.length })} /> : null
  },
  '/admin/workspaces/registries': async () => {
    const [t, { builtInImages, registries }] = await Promise.all([texts(), readWorkspaceRegistries()])
    const images = registries.reduce((sum, registry) => sum + registry.images, builtInImages)
    return images ? <Glance value={t('imageRegistries.images', { count: images })} /> : null
  },
  '/admin/android/display': () => serviceGlance('display'),
  '/admin/android/external-devices': async () => {
    const admin = await requireAdmin()
    const [t, { status }] = await Promise.all([texts(), externalDeviceClient.availability()])
    if (status === 'broker_unavailable') return <HealthGlance status='offline' />
    if (status !== 'available') return null
    const devices = await externalDeviceClient.rememberedDevices(admin.id)
    return devices.length ? <Glance value={t('externalDevices.remembered', { count: devices.length })} /> : null
  },
  '/admin/networking/firewall': () => serviceGlance('firewall'),
  '/admin/networking/egress-gateways': async () => {
    const [t, { availability, gateways }] = await Promise.all([texts(), orchestratorEgressGatewaysClient.list()])
    const total = gateways.length
    if (!availability.available || !total) return null
    const connected = gateways.filter(({ state }) => state === 'connected').length
    return (
      <Glance
        value={t('egressGateways.connected', { connected, total })}
        tone={connected < total ? 'warning' : undefined}
      />
    )
  }
}

/** A glance that cannot be read leaves its place empty, and the link and every other glance alone. */
const GlanceSlot = async ({ page, read }: { page: string; read: () => Promise<ReactNode> }) => {
  await requireAdmin()
  return read().catch((error: unknown) => {
    unstable_rethrow(error)
    logger.warn('section_page.glance_unavailable', {
      page,
      errorName: error instanceof Error ? error.name : 'UnknownError'
    })
    return null
  })
}

/** A glance for each of these addresses that has one. Each streams in by itself, so the links never wait. */
export const sectionGlances = (hrefs: readonly string[]): Record<string, ReactNode> =>
  Object.fromEntries(
    hrefs.flatMap(href => {
      const read = glances[href as AppPath]
      if (!read) return []
      const slot = (
        <Suspense fallback={<GlancePlaceholder />}>
          <GlanceSlot
            page={href}
            read={read}
          />
        </Suspense>
      )
      return [[href, slot]]
    })
  )

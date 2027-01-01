'use client'

import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsList,
  DataGridDetailsLoading,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { useDetailsRead } from '@/shared/ui/data-grid/use-details-read'
import { MachineDetailsItem } from '../grid/machine-details-item'
import { hostServes } from './host-model'
import { useHostReason } from './use-host-reason'
import type {
  VirtualMachineHost,
  VirtualMachineHostResources,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'

/** Why a host is away, how Rebroid reaches it, what it has to give, and its machines. */
export const HostDetails = ({
  host,
  machines,
  machineCount
}: {
  host: VirtualMachineHost
  /** The machines of every host. Undefined while virtual machines are off. */
  machines: readonly VirtualMachineSummary[] | undefined
  /** Undefined until the host has been read. */
  machineCount: number | undefined
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const tDetails = useTranslations('virtualMachines.hosts.rowDetails')
  const formatters = useFormatters()
  const reason = useHostReason(host)
  const connected = host.state.state === 'connected'
  const readsLibvirt = machines !== undefined && connected && (hostServes(host, false)?.libvirt ?? false)
  const { data: resources, failed } = useDetailsRead<VirtualMachineHostResources>(
    readsLibvirt ? `/api/bff/virtual-machines/hosts/${encodeURIComponent(host.id)}/resources` : null,
    host.state.since
  )
  const { info } = host.state
  const fingerprint = host.ssh?.pinnedFingerprint
  // Those that run come first, as they are what a change of the host disturbs.
  const own = (machines ?? [])
    .filter(machine => machine.hostId === host.id)
    .toSorted((a, b) => Number(isVirtualMachineRunning(b.state)) - Number(isVirtualMachineRunning(a.state)))
  const hasFacts = Boolean(reason || info || host.agent || fingerprint || readsLibvirt)
  return (
    <>
      {hasFacts ? (
        <DataGridDetailsSection title={tDetails('host')}>
          <DataGridDetailsFacts>
            {reason ? <DataGridDetailsFact label={t('overview.reason')}>{reason}</DataGridDetailsFact> : null}
            {info ? <DataGridDetailsFact label={t('overview.hostname')}>{info.hostname}</DataGridDetailsFact> : null}
            {resources ? (
              <>
                <DataGridDetailsFact label={t('resources.cpu')}>
                  {tDetails('cpus', { count: resources.cpuCount })}
                </DataGridDetailsFact>
                <DataGridDetailsFact label={t('resources.memory')}>
                  {formatters.memorySize(resources.memory.totalKib * 1024)}
                </DataGridDetailsFact>
              </>
            ) : null}
            {host.agent ? (
              <>
                <DataGridDetailsFact label={t('overview.agentVersion')}>{host.agent.version}</DataGridDetailsFact>
                <DataGridDetailsFact label={t('overview.agentAddress')}>{host.agent.address}</DataGridDetailsFact>
              </>
            ) : null}
            {fingerprint ? (
              <DataGridDetailsFact label={tDetails('hostKey')}>
                <code className='text-xs'>{fingerprint}</code>
              </DataGridDetailsFact>
            ) : null}
          </DataGridDetailsFacts>
          {readsLibvirt && !resources && !failed ? <DataGridDetailsLoading rows={2} /> : null}
        </DataGridDetailsSection>
      ) : null}
      {own.length > 0 || (machines && machineCount === 0) ? (
        <DataGridDetailsSection title={t('columns.machines')}>
          {own.length > 0 ? (
            <DataGridDetailsList items={own}>
              {machine => (
                <MachineDetailsItem
                  key={machine.uuid}
                  machine={machine}
                />
              )}
            </DataGridDetailsList>
          ) : (
            <p className='text-sm text-foreground-muted'>{tDetails('noMachines')}</p>
          )}
        </DataGridDetailsSection>
      ) : null}
    </>
  )
}

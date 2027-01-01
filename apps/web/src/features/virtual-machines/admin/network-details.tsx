'use client'

import { useTranslations } from 'next-intl'
import {
  DataGridDetailsFailed,
  DataGridDetailsList,
  DataGridDetailsLoading,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { useDetailsRead } from '@/shared/ui/data-grid/use-details-read'
import { MachineDetailsItem } from '../grid/machine-details-item'
import type { VirtualMachineNetwork, VirtualMachineNetworkMachine } from '@/shared/contracts/virtual-machines'

/** The machines on the network, with the address each one got there. */
export const NetworkDetails = ({ network }: { network: VirtualMachineNetwork }) => {
  const t = useTranslations('virtualMachines.admin.networks.detail')
  const { data: machines, failed } = useDetailsRead<VirtualMachineNetworkMachine[]>(
    `/api/bff/virtual-machines/hosts/${encodeURIComponent(network.hostId)}/networks/${encodeURIComponent(network.uuid)}/machines`,
    network.state
  )
  return (
    <DataGridDetailsSection title={t('attached')}>
      {machines || failed ? null : <DataGridDetailsLoading rows={3} />}
      {failed ? <DataGridDetailsFailed /> : null}
      {machines?.length === 0 ? <p className='text-sm text-foreground-muted'>{t('attachedNone')}</p> : null}
      {machines?.length ? (
        <DataGridDetailsList items={machines}>
          {machine => (
            <MachineDetailsItem
              key={machine.uuid}
              machine={machine}
              detail={machine.interfaces.map(({ mac, addresses }) => (
                <div
                  key={mac}
                  className='font-mono'
                >
                  {[addresses?.join(', '), mac].filter(Boolean).join(' · ')}
                </div>
              ))}
            />
          )}
        </DataGridDetailsList>
      ) : null}
    </DataGridDetailsSection>
  )
}

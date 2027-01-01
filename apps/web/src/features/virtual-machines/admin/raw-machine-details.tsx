'use client'

import { useTranslations } from 'next-intl'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsFailed,
  DataGridDetailsItem,
  DataGridDetailsList,
  DataGridDetailsLoading,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { useDetailsRead } from '@/shared/ui/data-grid/use-details-read'
import { attachmentTarget } from '../machine/devices/device-items'
import { sourceText } from '../machine/storage/storage-model'
import type { VirtualMachineDetailRead, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

/** The disks and network cards of a machine, and what was written about it. */
export const RawMachineDetails = ({ machine }: { machine: VirtualMachineSummary }) => {
  const t = useTranslations('virtualMachines.machine.overview')
  const tDetails = useTranslations('virtualMachines.admin.machines.rowDetails')
  const tIdentity = useTranslations('virtualMachines.admin.machine.identity')
  const tPlatform = useTranslations('virtualMachines.admin.machine.platform')
  const { data, failed } = useDetailsRead<VirtualMachineDetailRead>(
    virtualMachineRoute(machine.hostId, machine.uuid),
    machine.state
  )
  const { disks, interfaces } = data?.machine ?? {}
  return (
    <>
      <DataGridDetailsSection title={t('disks')}>
        {data || failed ? null : <DataGridDetailsLoading rows={2} />}
        {failed ? <DataGridDetailsFailed /> : null}
        {disks?.length === 0 ? <p className='text-sm text-foreground-muted'>{tDetails('noDisks')}</p> : null}
        {disks?.length ? (
          <DataGridDetailsList items={disks}>
            {disk => (
              <DataGridDetailsItem
                key={disk.target}
                detail={
                  sourceText(disk.source) ??
                  (disk.device === 'cdrom' || disk.device === 'floppy' ? tDetails('noMedia') : null)
                }
                aside={disk.bus}
              >
                <span className='font-mono text-xs'>{disk.target}</span>
              </DataGridDetailsItem>
            )}
          </DataGridDetailsList>
        ) : null}
      </DataGridDetailsSection>
      {failed ? null : (
        <DataGridDetailsSection title={t('networkInterfaces')}>
          {data ? null : <DataGridDetailsLoading rows={1} />}
          {interfaces?.length === 0 ? (
            <p className='text-sm text-foreground-muted'>{tDetails('noInterfaces')}</p>
          ) : null}
          {interfaces?.length ? (
            <DataGridDetailsList items={interfaces}>
              {card => (
                <DataGridDetailsItem
                  key={card.mac}
                  detail={<span className='font-mono'>{card.mac}</span>}
                  aside={card.model}
                >
                  {attachmentTarget(card.attachment) ?? card.attachment.kind}
                </DataGridDetailsItem>
              )}
            </DataGridDetailsList>
          ) : null}
        </DataGridDetailsSection>
      )}
      <DataGridDetailsSection title={tDetails('about')}>
        <DataGridDetailsFacts>
          {machine.note ? (
            <DataGridDetailsFact label={tIdentity('note')}>
              <span className='whitespace-pre-line'>{machine.note}</span>
            </DataGridDetailsFact>
          ) : null}
          {machine.tags.length > 0 ? (
            <DataGridDetailsFact label={tIdentity('tags')}>{machine.tags.join(', ')}</DataGridDetailsFact>
          ) : null}
          {machine.firmware ? (
            <DataGridDetailsFact label={tIdentity('firmware')}>
              {[
                tPlatform(`firmwareKind.${machine.firmware.type}`),
                machine.firmware.secureBoot ? tDetails('secureBoot') : null
              ]
                .filter(Boolean)
                .join(' · ')}
            </DataGridDetailsFact>
          ) : null}
          <DataGridDetailsFact label={tIdentity('uuid')}>
            <code className='text-xs'>{machine.uuid}</code>
          </DataGridDetailsFact>
        </DataGridDetailsFacts>
      </DataGridDetailsSection>
    </>
  )
}

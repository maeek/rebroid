'use client'

import type { ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import { type VirtualMachineListItem } from '@/shared/model/machines/machine-list-item'
import { isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { virtualMachineRef } from '@/shared/model/workflows/machine-refs'
import { DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { InventoryRow } from '@/shared/ui/inventory-row'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { MachinePulse } from '@/shared/ui/machine-pulse/machine-pulse'
import { RestartNeeded } from '@/shared/ui/machine-state/restart-needed'
import { VirtualMachineStateBadge } from '@/shared/ui/machine-state/virtual-machine-state-badge'

/** A virtual machine in list view: icon, name, kind, host and owner, tags, state and its actions. */
export function VirtualMachineInventoryRow({
  item,
  shuttingDown,
  showOwner,
  ...row
}: {
  item: VirtualMachineListItem
  shuttingDown: boolean
  /** Administrators see whose machine it is. */
  showOwner: boolean
} & Pick<ComponentProps<typeof InventoryRow>, 'groups' | 'quickAction' | 'selection'>) {
  const t = useTranslations('machines.source')
  const { machine, host } = item
  const running = isVirtualMachineRunning(machine.state)
  return (
    <InventoryRow
      {...row}
      device={item}
      href={item.href}
      machine={virtualMachineRef(machine)}
      facts={[t('vm'), host?.name ?? machine.hostId, showOwner ? item.ownerDisplayName : null]
        .filter(Boolean)
        .join(' · ')}
      leading={
        <MachineIconTile
          icon={machine.icon ?? machine.osIcon}
          name={item.name}
          color={machine.color}
          className='size-9'
          glyphClassName='size-6'
        />
      }
      extra={
        <>
          {machine.tags.length > 0 && (
            <DataGridTags
              className='hidden max-w-48 sm:flex'
              items={machine.tags.map(tag => ({
                key: tag,
                label: tag,
                node: (
                  <span className='block truncate rounded-control border border-surface-border/60 bg-surface-band/65 px-2 py-0.5 text-xs text-foreground-muted'>
                    {tag}
                  </span>
                )
              }))}
            />
          )}
          <div className='hidden shrink-0 items-center gap-5 lg:flex'>
            <MachinePulse
              hostId={machine.hostId}
              uuid={machine.uuid}
              running={running}
              metric='cpu'
            />
            <MachinePulse
              hostId={machine.hostId}
              uuid={machine.uuid}
              running={running}
              metric='memory'
            />
          </div>
        </>
      }
      status={
        <span className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          <VirtualMachineStateBadge
            state={virtualMachineState(machine, { inFlightShutdown: shuttingDown, stale: host?.stale ?? false })}
          />
          {machine.restartNeeded && <RestartNeeded />}
        </span>
      }
    />
  )
}

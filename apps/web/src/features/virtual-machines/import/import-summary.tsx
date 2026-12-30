'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { formatMemorySize } from '@/lib/format-bytes'
import { HostName } from '@/shared/ui/host-name'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import type { VirtualMachineImportPlan } from '@/shared/contracts/virtual-machines'

/** The CPU and memory in one line. Null for a file that does not say them. */
export const useImportHardwareText = () => {
  const t = useTranslations('virtualMachines.provisioning.size')
  const locale = useLocale()
  return ({ vcpus, memoryBytes }: VirtualMachineImportPlan) =>
    vcpus === null || memoryBytes === null ? null : t('spec', { vcpus, memory: formatMemorySize(memoryBytes, locale) })
}

/** The system as libosinfo names it, such as `ubuntu 24.04` of `http://ubuntu.com/ubuntu/24.04`. */
const systemOf = (osId: string) =>
  URL.canParse(osId) ? new URL(osId).pathname.split('/').filter(Boolean).join(' ') : osId

/** The machine in a few lines, as it will be on the host. */
export const ImportSummary = ({
  name,
  color,
  plan,
  children
}: {
  name: string
  color: string | null
  plan: VirtualMachineImportPlan | undefined
  /** Actions under the summary. */
  children: ReactNode
}) => {
  const t = useTranslations('virtualMachines.import')
  const tSummary = useTranslations('virtualMachines.provisioning.summary')
  const hardwareText = useImportHardwareText()
  const firmware = ({ firmware: { type, secureBoot } }: VirtualMachineImportPlan) =>
    t(`firmware.${secureBoot ? 'secureBoot' : type}`)
  const rows: [string, string | null | undefined][] = [
    [tSummary('system'), plan?.osId && systemOf(plan.osId)],
    [tSummary('hardware'), plan && hardwareText(plan)],
    [t('firmware.label'), plan && firmware(plan)],
    [t('machineType'), plan?.machineType]
  ]
  return (
    <div className='grid gap-4'>
      <div className='flex min-w-0 items-center gap-3'>
        <MachineIconTile
          icon={null}
          name={name}
          color={color}
          className='size-10'
          glyphClassName='size-5'
        />
        <div className='grid min-w-0'>
          <strong className='truncate text-base font-medium'>{name || tSummary('untitled')}</strong>
          {plan ? (
            <HostName
              hostId={plan.host.hostId}
              name={plan.host.name}
              className='text-xs'
            />
          ) : (
            <Skeleton className='h-4 w-20' />
          )}
        </div>
      </div>
      <dl className='grid gap-2 text-sm'>
        {rows
          .filter(([, value]) => !plan || value)
          .map(([label, value]) => (
            <div
              key={label}
              className='grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3'
            >
              <dt className='text-foreground-muted'>{label}</dt>
              <dd className='min-w-0 truncate'>{value ?? <Skeleton className='h-5 w-28' />}</dd>
            </div>
          ))}
      </dl>
      {children}
    </div>
  )
}

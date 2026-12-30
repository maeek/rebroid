'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { formatMemorySize } from '@/lib/format-bytes'
import { gib } from '@/shared/model/virtual-machines/new-machine'
import { HostName } from '@/shared/ui/host-name'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { useMemoryText } from './recipe-form'
import type { RecipeDraft } from './recipe-draft'
import type { VirtualMachineCreationOptions } from '@/shared/contracts/virtual-machines'

const volumeName = (key: string | null) => (key ? key.slice(key.indexOf('/') + 1) : '')

const useDiskText = () => {
  const t = useTranslations('virtualMachines.provisioning')
  const locale = useLocale()
  return ({ disk }: RecipeDraft) => {
    switch (disk.source) {
      case 'new':
        return t('summary.diskNew', { size: formatMemorySize(disk.sizeGib * gib, locale) })
      case 'clone':
        return disk.mode === 'linked'
          ? t('summary.diskLinked', { name: volumeName(disk.volume) })
          : t('summary.diskClone', { name: volumeName(disk.volume) })
      case 'existing':
        return t('summary.diskExisting', { name: volumeName(disk.volume) })
      default:
        return t('summary.diskNone')
    }
  }
}

/** The hardware in one line, for the bar under the form. */
export const useMachineSummaryText = () => {
  const t = useTranslations('virtualMachines.provisioning')
  const memoryText = useMemoryText()
  const diskText = useDiskText()
  return (draft: RecipeDraft) => {
    const hardware = t('size.spec', { vcpus: draft.vcpus, memory: memoryText(draft.memoryMib) })
    return draft.disk.source === 'none' ? hardware : `${hardware} · ${diskText(draft)}`
  }
}

/** The new machine in a few lines, as the form currently describes it. */
export const MachineSummary = ({
  name,
  color,
  draft,
  options,
  children
}: {
  name: string
  color: string | null
  /** Null until the agent has said what it offers. */
  draft: RecipeDraft | null
  options: VirtualMachineCreationOptions | undefined
  /** Actions and notices under the summary. */
  children?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.provisioning')
  const memoryText = useMemoryText()
  const diskText = useDiskText()
  const preset = options?.presets.find(item => item.id === draft?.osPreset)
  const network = () => {
    if (!draft?.network) return t('network.none')
    return draft.network.slice(draft.network.indexOf(':') + 1)
  }
  const rows: [string, string | null][] = [
    [t('summary.system'), draft && t(`presets.${draft.osPreset}`)],
    [t('summary.hardware'), draft && t('size.spec', { vcpus: draft.vcpus, memory: memoryText(draft.memoryMib) })],
    [t('summary.disk'), draft && diskText(draft)],
    [t('summary.image'), draft && (draft.cdrom ? volumeName(draft.cdrom) : t('summary.imageNone'))],
    [t('summary.network'), draft && network()]
  ]
  return (
    <div className='grid gap-4'>
      <div className='flex min-w-0 items-center gap-3'>
        <MachineIconTile
          icon={preset?.icon}
          name={name}
          color={color}
          className='size-10'
          glyphClassName='size-5'
        />
        <div className='grid min-w-0'>
          <strong className='truncate text-base font-medium'>{name || t('summary.untitled')}</strong>
          {options ? (
            <HostName
              hostId={options.host.hostId}
              name={options.host.name}
              className='text-xs'
            />
          ) : (
            <Skeleton className='h-4 w-20' />
          )}
        </div>
      </div>
      <dl className='grid gap-2 text-sm'>
        {rows.map(([label, value]) => (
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

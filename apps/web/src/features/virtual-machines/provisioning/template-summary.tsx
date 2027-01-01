import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { machineIconFor } from '@/shared/model/virtual-machines/os-preset-icons'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { useTemplateSpec } from './use-template-spec'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'

/** The new machine as its template describes it. */
export const TemplateSummary = ({
  name,
  color,
  template,
  children
}: {
  name: string
  color: string | null
  /** Null while there is none to use. */
  template: VirtualMachineTemplate | null
  children?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.provisioning')
  const spec = useTemplateSpec()
  const shownName = name || template?.name || t('summary.untitled')
  return (
    <div className='grid gap-4'>
      <div className='flex min-w-0 items-center gap-3'>
        <MachineIconTile
          icon={template && machineIconFor(template.summary.osPreset)}
          name={shownName}
          color={color}
          className='size-10'
          glyphClassName='size-5'
        />
        <div className='grid min-w-0'>
          <strong className='truncate text-base font-medium'>{shownName}</strong>
          {template ? (
            <span className='truncate text-xs text-foreground-muted'>{t(`presets.${template.summary.osPreset}`)}</span>
          ) : (
            <Skeleton className='h-4 w-20' />
          )}
        </div>
      </div>
      {template?.description ? <p className='text-sm text-foreground-muted'>{template.description}</p> : null}
      {template ? <p className='text-sm'>{spec(template)}</p> : null}
      {children}
    </div>
  )
}

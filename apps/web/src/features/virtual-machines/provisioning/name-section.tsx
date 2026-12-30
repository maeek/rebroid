'use client'

import type { ReactNode } from 'react'
import { machineMetadataLimits } from '@rebroid/core/virtual-machines/limits'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Section } from '@/components/ui/section'
import { MachineColorField } from '@/shared/ui/machine-icon/machine-color-picker'
import { formGridClassName } from './form-grid'
import type { MachineColorKey } from '@rebroid/core/machines/colors'

/**
 * The name people see, the name libvirt keeps and the icon's color. The caller adds what else belongs to the machine as a
 * whole, such as where it runs.
 */
export const NameSection = ({
  displayName,
  hostName,
  color,
  onColorChange,
  onDisplayNameChange,
  onHostNameChange,
  hostNameError,
  children
}: {
  displayName: string
  hostName: string
  color: MachineColorKey | null
  onColorChange: (color: MachineColorKey | null) => void
  onDisplayNameChange: (value: string) => void
  onHostNameChange: (value: string) => void
  /** What is wrong with the name on the host, if anything is. */
  hostNameError: string | undefined
  /** More fields of the machine as a whole. */
  children: ReactNode
}) => {
  const t = useTranslations('virtualMachines.provisioning.name')
  return (
    <Section
      surface='panel'
      title={t('title')}
    >
      <div className={formGridClassName}>
        <FormField
          layout='vertical'
          label={t('label')}
        >
          <Input
            value={displayName}
            maxLength={machineMetadataLimits.maxDisplayNameLength}
            placeholder={t('placeholder')}
            onChange={event => onDisplayNameChange(event.target.value)}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('hostName')}
          error={hostNameError}
        >
          <Input
            value={hostName}
            maxLength={64}
            className='font-mono'
            aria-invalid={hostNameError ? true : undefined}
            onChange={event => onHostNameChange(event.target.value)}
          />
        </FormField>
        {children}
        <div className='col-span-full'>
          <MachineColorField
            name={displayName.trim() || hostName}
            value={color}
            onChange={onColorChange}
          />
        </div>
      </div>
    </Section>
  )
}

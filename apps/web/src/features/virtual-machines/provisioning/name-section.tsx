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
 * The name people see, the name libvirt keeps and the icon's color. A template names the machine on the host itself. The
 * caller adds what else belongs to the machine as a
 * whole, such as where it runs.
 */
export const NameSection = ({
  displayName,
  placeholder,
  host,
  color,
  onColorChange,
  onDisplayNameChange,
  children
}: {
  displayName: string
  /** What the machine is called while no name is typed. */
  placeholder?: string
  /** The name on the host, where the person chooses it. */
  host?: { name: string; error: string | undefined; onChange: (value: string) => void }
  color: MachineColorKey | null
  onColorChange: (color: MachineColorKey | null) => void
  onDisplayNameChange: (value: string) => void
  /** More fields of the machine as a whole. */
  children?: ReactNode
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
            placeholder={placeholder ?? t('placeholder')}
            onChange={event => onDisplayNameChange(event.target.value)}
          />
        </FormField>
        {host ? (
          <FormField
            layout='vertical'
            label={t('hostName')}
            error={host.error}
          >
            <Input
              value={host.name}
              maxLength={64}
              className='font-mono'
              aria-invalid={host.error ? true : undefined}
              onChange={event => host.onChange(event.target.value)}
            />
          </FormField>
        ) : null}
        {children}
        <div className='col-span-full'>
          <MachineColorField
            name={displayName.trim() || host?.name || placeholder || ''}
            value={color}
            onChange={onColorChange}
          />
        </div>
      </div>
    </Section>
  )
}

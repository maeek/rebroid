'use client'

import { useTranslations } from 'next-intl'
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox'
import type { Zone } from '@/shared/contracts/zones'

/** Chooses zones. A field around it gives it its label. */
export const ZonesSelect = ({
  zones,
  value,
  onChange,
  ...field
}: {
  zones: readonly Zone[]
  value: string[]
  onChange: (zoneIds: string[]) => void
  disabled?: boolean
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) => {
  const t = useTranslations('zones')
  return (
    <MultiSelectCombobox
      {...field}
      value={value}
      options={zones.map(({ id, name, enabled }) => ({
        value: id,
        label: name,
        ...(!enabled && { description: t('state.disabled') })
      }))}
      placeholder={t('choose')}
      emptyLabel={t('noneFound')}
      onValueChange={onChange}
    />
  )
}

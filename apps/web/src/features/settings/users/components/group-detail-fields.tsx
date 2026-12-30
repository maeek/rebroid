'use client'

import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { FieldErrors } from './use-refused-fields'

type GroupDetails = { name: string; description: string }

/** What a group is called and who belongs to it, for a new group and a saved one. */
export const GroupDetailFields = ({
  draft,
  errors,
  onChange
}: {
  draft: GroupDetails
  errors: FieldErrors
  onChange: (patch: Partial<GroupDetails>) => void
}) => {
  const t = useTranslations('settingsUsers.group.details')
  return (
    <SettingsSection title={t('title')}>
      <SettingsField
        wide
        required
        field='name'
        label={t('name')}
        error={errors.name}
      >
        <Input
          value={draft.name}
          required
          autoComplete='off'
          placeholder={t('namePlaceholder')}
          onChange={event => onChange({ name: event.target.value })}
        />
      </SettingsField>
      <SettingsField
        wide
        field='description'
        label={t('description')}
        description={t('descriptionHint')}
        error={errors.description}
      >
        <Textarea
          value={draft.description}
          rows={2}
          placeholder={t('descriptionPlaceholder')}
          onChange={event => onChange({ description: event.target.value })}
        />
      </SettingsField>
    </SettingsSection>
  )
}

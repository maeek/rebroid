'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Section } from '@/components/ui/section'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { UserAvatarInput } from '@/features/settings/general/user-avatar-input'
import { sourceLocale } from '@/i18n/locales'
import { LanguageSelect } from '@/shared/ui/language/language-select'
import type { GroupDraft } from '../group-edit-page-model'
import type { UserDraft } from '../user-edit-page-model'

export const UserAccountSections = ({
  draft,
  onChange,
  disabled = false,
  onAvatarPendingChange
}: {
  onAvatarPendingChange?: (pending: boolean) => void
  draft?: UserDraft
  onChange?: (patch: Partial<UserDraft>) => void
  disabled?: boolean
}) => {
  const tCommon = useTranslations('common')
  const t = useTranslations('settingsUsers')
  return (
    <div className='grid min-w-0 gap-6'>
      <Section
        title={t('identity.title')}
        surface='plain'
      >
        <div className='grid gap-x-form-column gap-y-4 sm:grid-cols-2'>
          <FormField
            layout='vertical'
            label={t('identity.username')}
            field='username'
            required
          >
            <Input
              value={draft?.username ?? ''}
              required
              autoComplete='username'
              onChange={event => onChange?.({ username: event.target.value })}
            />
          </FormField>
          <FormField
            layout='vertical'
            label={t('identity.displayName')}
            field='name'
          >
            <Input
              value={draft?.name ?? ''}
              autoComplete='name'
              onChange={event => onChange?.({ name: event.target.value })}
            />
          </FormField>
          <FormField
            layout='vertical'
            label={tCommon('language.label')}
            field='locale'
            description={t('userLanguage.editDescription')}
          >
            <LanguageSelect
              value={draft?.locale ?? sourceLocale}
              disabled={disabled}
              onValueChange={locale => onChange?.({ locale })}
            />
          </FormField>
        </div>
      </Section>
      <Section
        title={t('identity.password')}
        surface='plain'
      >
        <FormField
          layout='vertical'
          label={t('identity.newPassword')}
          field='password'
          description={t('identity.newPasswordHint')}
        >
          <Input
            value={draft?.password ?? ''}
            type='password'
            autoComplete='new-password'
            onChange={event => onChange?.({ password: event.target.value })}
          />
        </FormField>
      </Section>
      <Section
        title={t('identity.status')}
        surface='plain'
      >
        <FormField
          layout='vertical'
          label={t('identity.active')}
          field='disabled'
          description={t('identity.activeHint')}
        >
          <Switch
            disabled={disabled}
            checked={!draft?.disabled}
            onCheckedChange={checked => onChange?.({ disabled: !checked })}
          />
        </FormField>
      </Section>
      <Section
        title={t('identity.appearance')}
        surface='plain'
      >
        <UserAvatarInput
          field='avatarDataUrl'
          onPendingChange={onAvatarPendingChange}
          name={draft?.name || draft?.username || ''}
          avatar={draft?.avatarDataUrl ?? null}
          disabled={disabled}
          onChange={avatarDataUrl => onChange?.({ avatarDataUrl })}
        />
      </Section>
    </div>
  )
}

export const GroupDetailsSections = ({
  draft,
  onChange,
  disabled = false
}: {
  draft?: GroupDraft
  onChange?: (patch: Partial<GroupDraft>) => void
  disabled?: boolean
}) => {
  const t = useTranslations('settingsUsers.groupDetails')
  return (
    <div className='grid min-w-0 gap-6'>
      <Section
        title={t('title')}
        surface='plain'
      >
        <div className='grid gap-x-form-column gap-y-4 sm:grid-cols-2'>
          <FormField
            layout='vertical'
            label={t('name')}
            field='name'
            description={t('nameHint')}
            required
          >
            <Input
              value={draft?.name ?? ''}
              disabled={disabled}
              required
              onChange={event => onChange?.({ name: event.target.value })}
            />
          </FormField>
        </div>
      </Section>
      <Section
        title={t('notes')}
        surface='plain'
      >
        <FormField
          layout='vertical'
          label={t('description')}
          field='description'
          description={t('descriptionHint')}
        >
          <Textarea
            value={draft?.description ?? ''}
            disabled={disabled}
            rows={3}
            onChange={event => onChange?.({ description: event.target.value })}
          />
        </FormField>
      </Section>
    </div>
  )
}

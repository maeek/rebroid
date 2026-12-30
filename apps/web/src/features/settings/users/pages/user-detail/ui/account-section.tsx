'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { UserAvatarInput } from '@/features/settings/general/user-avatar-input'
import { sourceLocale, type Locale } from '@/i18n/locales'
import { updateUserAction } from '@/server/users/actions/update-user-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { LanguageSelect } from '@/shared/ui/language/language-select'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { useRefusedFields } from '../../../components/use-refused-fields'
import { changedValues } from '../../../model/changed-values'
import type { UserActions } from '../../../components/use-user-actions'
import type { PublicUser } from '@/shared/contracts/auth-user'

type ProfileDraft = { avatarDataUrl: string | null; username: string; name: string; locale: Locale }

const toProfileDraft = (user: ProfileDraft): ProfileDraft => ({
  avatarDataUrl: user.avatarDataUrl,
  username: user.username,
  name: user.name,
  locale: user.locale
})

const emptyProfile: ProfileDraft = { avatarDataUrl: null, username: '', name: '', locale: sourceLocale }

const formId = 'user-profile-form'

/** Whether and how the user gets in. Both sign the user out, so each asks first and applies at once. */
const SignInSection = ({ user, actions }: { user?: PublicUser; actions: UserActions }) => {
  const t = useTranslations('settingsUsers.user.signIn')
  return (
    <SettingsSection title={t('title')}>
      <SettingsField
        label={t('active')}
        description={t('activeHint')}
      >
        <MutationSwitch
          feedback='before'
          checked={user ? !user.disabled : true}
          disabled={actions.pending}
          pending={actions.switching}
          onCheckedChange={active => {
            if (!user) return
            if (active) actions.enable([user])
            else actions.askDisable([user])
          }}
        />
      </SettingsField>
      <SettingsItem
        title={t('password')}
        description={t('passwordHint')}
      >
        <Button
          type='button'
          variant='secondary'
          size='sm'
          disabled={!user || actions.pending}
          onClick={() => {
            if (user) actions.askResetPassword(user)
          }}
        >
          {t('reset')}
        </Button>
      </SettingsItem>
    </SettingsSection>
  )
}

/** Who the user is, how they sign in, and the end of the account. The bar saves the profile, which signs nobody out. */
export const UserAccountSection = ({ user, actions }: { user?: PublicUser; actions: UserActions }) => {
  const t = useTranslations('settingsUsers.user')
  const tCommon = useTranslations('common')
  const router = useRouter()
  const fields = useRefusedFields()
  const [preparingPhoto, setPreparingPhoto] = useState(false)
  const form = useSavedDraft<ProfileDraft, ProfileDraft>({
    saved: toProfileDraft(user ?? emptyProfile),
    toDraft: toProfileDraft,
    save: async (draft, saved) => {
      if (!user) return saved
      const updated = unwrapActionResult(await updateUserAction(user.id, changedValues(draft, saved)))
      router.refresh()
      return toProfileDraft(updated)
    },
    failed: error => fields.refuse(t('saveFailed'), error),
    loading: !user
  })
  const { draft } = form
  const change = (patch: Partial<ProfileDraft>) => {
    fields.edited(patch)
    form.change(patch)
  }
  const save = () => {
    if (form.bar.changeCount === 0 || preparingPhoto) return
    if (draft.username.trim() === '') fields.mark({ username: t('profile.usernameMissing') })
    else void form.save()
  }

  const sections = (
    <SettingsSections>
      <SettingsSection title={t('profile.title')}>
        <form
          id={formId}
          noValidate
          onSubmit={event => {
            event.preventDefault()
            save()
          }}
        >
          <fieldset
            disabled={form.pending}
            className='min-w-0 divide-y divide-surface-border/45'
          >
            <UserAvatarInput
              field='avatarDataUrl'
              name={draft.name || draft.username}
              avatar={draft.avatarDataUrl}
              disabled={form.pending}
              onChange={avatarDataUrl => change({ avatarDataUrl })}
              onPendingChange={setPreparingPhoto}
            />
            <SettingsField
              wide
              required
              field='username'
              label={t('profile.username')}
              error={fields.errors.username}
            >
              <Input
                value={draft.username}
                required
                autoComplete='off'
                autoCapitalize='none'
                spellCheck={false}
                onChange={event => change({ username: event.target.value })}
              />
            </SettingsField>
            <SettingsField
              wide
              field='name'
              label={t('profile.displayName')}
            >
              <Input
                value={draft.name}
                autoComplete='off'
                onChange={event => change({ name: event.target.value })}
              />
            </SettingsField>
            <SettingsField
              wide
              field='locale'
              label={tCommon('language.label')}
              description={t('profile.languageHint')}
            >
              <LanguageSelect
                value={draft.locale}
                disabled={form.pending}
                onValueChange={locale => change({ locale })}
              />
            </SettingsField>
          </fieldset>
        </form>
      </SettingsSection>
      <SignInSection
        user={user}
        actions={actions}
      />
      <SettingsSection
        title={t('delete.section')}
        tone='danger'
      >
        <SettingsItem
          title={t('delete.title')}
          description={t('delete.description')}
        >
          <Button
            type='button'
            variant='danger'
            size='sm'
            disabled={!user || actions.pending}
            onClick={() => {
              if (user) actions.askDelete([user])
            }}
          >
            {t('delete.action')}
          </Button>
        </SettingsItem>
      </SettingsSection>
    </SettingsSections>
  )
  if (!user) return <FormLoadingBoundary>{sections}</FormLoadingBoundary>
  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <div ref={fields.root}>{sections}</div>
      <UnsavedChanges
        {...form.bar}
        saveDisabled={preparingPhoto}
        form={formId}
        onDiscard={() => {
          fields.clear()
          form.discard()
        }}
      />
    </FieldChangesProvider>
  )
}

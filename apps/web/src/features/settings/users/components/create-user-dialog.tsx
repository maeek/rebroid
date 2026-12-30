'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { createUserAction } from '@/server/users/actions/create-user-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { GroupMembershipPicker } from '@/shared/ui/group-membership-picker'
import { LanguageSelect } from '@/shared/ui/language/language-select'
import { NewPasswordField } from './new-password-field'
import { useCreateDialog } from './use-create-dialog'
import { useRefusal } from './use-refused-fields'
import type { PublicUser, UserGroupOption } from '@/shared/contracts/auth-user'
import type { NewUserPolicy } from '@/shared/model/settings/account-policy'

type CreateUserProps = {
  groups: UserGroupOption[]
  policy: NewUserPolicy
  onCreated: (user: PublicUser) => void
}

const CreateUserForm = ({ groups, policy, onCreated }: CreateUserProps) => {
  const t = useTranslations('settingsUsers.createUser')
  const tCommon = useTranslations('common')
  const refusal = useRefusal()
  const { run, pending, failure, clearFailure } = useAction()
  const [draft, setDraft] = useState(() => ({
    username: '',
    name: '',
    password: '',
    groupIds: policy.defaultGroupIds.filter(id => groups.some(group => group.id === id)),
    locale: policy.defaultLocale
  }))
  const change = (patch: Partial<typeof draft>) => {
    clearFailure()
    setDraft(current => ({ ...current, ...patch }))
  }
  const refused = refusal(failure?.details)
  const temporary = policy.passwordChangeRequired

  const create = () =>
    run(async () => {
      const { name, ...account } = draft
      const user = unwrapActionResult(
        await createUserAction({ ...account, ...(name.trim() !== '' && { name: name.trim() }) })
      )
      toast({ title: t('created'), variant: 'success' })
      onCreated(user)
    })

  return (
    <DialogForm
      onSubmit={() => void create()}
      submitLabel={t('submit')}
      pendingLabel={t('creating')}
      pending={pending}
      submitDisabled={!draft.username.trim() || !draft.password || draft.groupIds.length === 0}
      failure={Object.keys(refused).length > 0 ? null : failure}
      failed={failure !== null}
      failureTitle={t('createFailed')}
    >
      <FormField
        label={t('username')}
        layout='vertical'
        error={refused.username}
        required
      >
        <Input
          value={draft.username}
          required
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          onChange={event => change({ username: event.target.value })}
        />
      </FormField>
      <FormField
        label={t('displayName')}
        description={t('displayNameHint')}
        layout='vertical'
      >
        <Input
          value={draft.name}
          autoComplete='off'
          onChange={event => change({ name: event.target.value })}
        />
      </FormField>
      <NewPasswordField
        label={temporary ? t('temporaryPassword') : t('password')}
        description={temporary ? t('changeRequiredHint') : t('passwordHint')}
        error={refused.password}
        value={draft.password}
        minimumLength={policy.passwordMinimumLength}
        onChange={password => change({ password })}
      />
      <FormField
        label={tCommon('language.label')}
        description={t('languageHint')}
        layout='vertical'
      >
        <LanguageSelect
          value={draft.locale}
          disabled={pending}
          onValueChange={locale => change({ locale })}
        />
      </FormField>
      <FormField
        label={t('groups')}
        layout='vertical'
        error={refused.groupIds}
        required
      >
        <GroupMembershipPicker
          groups={groups}
          selectedGroupIds={draft.groupIds}
          disabled={pending}
          onChange={groupIds => change({ groupIds })}
        />
      </FormField>
    </DialogForm>
  )
}

export const CreateUserDialog = ({
  disabled = false,
  onCreated,
  ...props
}: CreateUserProps & { disabled?: boolean }) => {
  const t = useTranslations('settingsUsers.createUser')
  const { open, setOpen } = useCreateDialog(disabled)
  return (
    <>
      <Button
        type='button'
        size='sm'
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <IconPlus
          aria-hidden
          className='size-4'
        />
        {t('trigger')}
      </Button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        size='xl'
        title={t('title')}
        description={t('description')}
      >
        <CreateUserForm
          {...props}
          onCreated={user => {
            onCreated(user)
            setOpen(false)
          }}
        />
      </FormDialog>
    </>
  )
}

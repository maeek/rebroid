'use client'

import { useState } from 'react'
import { IconEye, IconEyeOff, IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { createUserAction } from '@/server/users/actions/create-user-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { GroupMembershipPicker } from '@/shared/ui/group-membership-picker'
import { LanguageSelect } from '@/shared/ui/language/language-select'
import { useCreateDialog } from './use-create-dialog'
import type { PublicUser, UserGroupOption } from '@/shared/contracts/auth-user'
import type { NewUserPolicy } from '@/shared/model/settings/account-policy'

const passwordAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export const CreateUserDialog = ({
  groups,
  onCreated,
  policy,
  disabled = false
}: {
  disabled?: boolean
  groups: UserGroupOption[]
  onCreated: (user: PublicUser) => void
  policy: NewUserPolicy
}) => {
  const failureText = useFailureText()
  const { passwordMinimumLength, passwordChangeRequired } = policy
  const defaultGroupIds = policy.defaultGroupIds.filter(id => groups.some(group => group.id === id))
  const { open, setOpen } = useCreateDialog(disabled)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [groupIds, setGroupIds] = useState(defaultGroupIds)
  const [locale, setLocale] = useState(policy.defaultLocale)
  const tCommon = useTranslations('common')
  const t = useTranslations('settingsUsers')
  const [isSaving, setIsSaving] = useState(false)
  const minimumLength = Math.max(1, passwordMinimumLength)
  const PasswordVisibilityIcon = passwordVisible ? IconEyeOff : IconEye

  const setDialogOpen = (nextOpen: boolean) => {
    if (!nextOpen) setPasswordVisible(false)
    setOpen(nextOpen)
  }

  const generatePassword = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(Math.max(24, passwordMinimumLength)))
    setPassword(Array.from(bytes, byte => passwordAlphabet.charAt(byte % passwordAlphabet.length)).join(''))
  }

  const createUser = async () => {
    setIsSaving(true)
    try {
      const user = unwrapActionResult(await createUserAction({ username, password, groupIds, locale }))
      onCreated(user)
      setUsername('')
      setPassword('')
      setGroupIds(defaultGroupIds)
      setLocale(policy.defaultLocale)
      setDialogOpen(false)
      toast({ title: t('createUser.created'), variant: 'success' })
    } catch (error) {
      toast({
        title: t('createUser.createFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog
      modal
      open={open}
      onOpenChange={setDialogOpen}
    >
      <DialogTrigger asChild>
        <Button
          size='sm'
          disabled={disabled}
        >
          <IconPlus className='size-4' />
          {t('createUser.trigger')}
        </Button>
      </DialogTrigger>
      <DialogContent
        data-editor-dialog=''
        className='sm:max-w-2xl'
      >
        <DialogHeader>
          <DialogTitle>{t('createUser.title')}</DialogTitle>
          <DialogDescription>{t('createUser.description')}</DialogDescription>
        </DialogHeader>
        <div className='grid gap-4'>
          <FormField
            controlId='create-user-username'
            label={t('createUser.username')}
            layout='vertical'
            required
          >
            <Input
              value={username}
              required
              aria-required='true'
              autoComplete='username'
              placeholder={t('createUser.usernamePlaceholder')}
              onChange={event => setUsername(event.target.value)}
            />
          </FormField>
          <FormField
            controlId='create-user-password'
            label={passwordChangeRequired ? t('createUser.temporaryPassword') : t('createUser.password')}
            layout='vertical'
            contentClassName='flex-row flex-wrap items-center gap-2'
            description={
              passwordChangeRequired ? (
                <span className='flex flex-wrap items-center gap-2'>
                  <Badge variant='warning'>{t('createUser.changeRequired')}</Badge>
                  {t('createUser.changeRequiredHint')}
                </span>
              ) : (
                t('createUser.passwordHint')
              )
            }
            required
          >
            <div className='relative min-w-36 flex-1'>
              <Input
                id='create-user-password'
                aria-describedby='create-user-password-description'
                className='pr-11 touch:pr-12'
                value={password}
                type={passwordVisible ? 'text' : 'password'}
                required
                aria-required='true'
                autoComplete='new-password'
                spellCheck={false}
                placeholder={t('createUser.passwordPlaceholder', { count: minimumLength })}
                disabled={isSaving}
                onChange={event => setPassword(event.target.value)}
              />
              <Button
                type='button'
                variant='ghost'
                size='icon-sm'
                className='absolute inset-y-0 right-0.5 my-auto touch:right-0'
                aria-label={passwordVisible ? t('createUser.hidePassword') : t('createUser.showPassword')}
                aria-controls='create-user-password'
                onClick={() => setPasswordVisible(visible => !visible)}
              >
                <PasswordVisibilityIcon aria-hidden='true' />
              </Button>
            </div>
            <div className='flex items-center gap-1'>
              <Button
                type='button'
                variant='secondary'
                aria-label={t('createUser.generatePassword')}
                disabled={isSaving}
                onClick={generatePassword}
              >
                {t('createUser.generate')}
              </Button>
              <CopyButton
                iconOnly
                size='icon-md'
                aria-label={t('createUser.copyPassword')}
                value={password}
                disabled={!password}
              />
            </div>
          </FormField>
          <FormField
            controlId='create-user-language'
            label={tCommon('language.label')}
            description={t('userLanguage.createDescription')}
            layout='vertical'
          >
            <LanguageSelect
              value={locale}
              onValueChange={setLocale}
              disabled={isSaving}
            />
          </FormField>
          <FormField
            label={t('createUser.groups')}
            layout='vertical'
            required
          >
            <GroupMembershipPicker
              groups={groups}
              selectedGroupIds={groupIds}
              onChange={setGroupIds}
            />
          </FormField>
        </div>
        <DialogFooter>
          <MutationButton
            pending={isSaving}
            pendingLabel={t('createUser.creating')}
            disabled={!username.trim() || !password || groupIds.length === 0}
            onClick={() => void createUser()}
          >
            {t('createUser.submit')}
          </MutationButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

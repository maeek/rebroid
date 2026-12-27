'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { signInLabel } from '@/shared/ui/connection-access/sign-in-draft'
import type { SavedSignIn } from '@rebroid/core/contracts/saved-sign-ins'

/** The saved sign-ins of the account that fit the computer, for someone who may use one there. */
export type SavedChoice = {
  signIns: readonly SavedSignIn[]
  /** The one that is used there now. */
  used: string | null
  /** The one that the form begins with, or null for its empty fields. */
  first: string | null
  /** Uses one from now on and connects with it. Null forgets the one in use. It reports a failure by itself. */
  onUse: (signInId: string | null) => Promise<void>
}

/** No id is like this. */
export const newSignIn = 'new'

/** Chooses between the saved sign-ins and typing one. */
export const SavedSignInField = ({
  signIns,
  value,
  onValueChange,
  disabled
}: Pick<SavedChoice, 'signIns'> & {
  value: string
  onValueChange: (value: string) => void
  disabled: boolean
}) => {
  const t = useTranslations('signIns.choice')
  const tForm = useTranslations('remoteScreen.signIn')
  return (
    <FormField
      layout='vertical'
      label={t('label')}
      hint={value === newSignIn ? undefined : tForm('savedHint')}
    >
      <Select
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
      >
        <SelectTrigger className='w-full'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {signIns.map(signIn => (
            <SelectItem
              key={signIn.id}
              value={signIn.id}
            >
              {signInLabel(signIn)}
            </SelectItem>
          ))}
          <SelectItem value={newSignIn}>{t('new')}</SelectItem>
        </SelectContent>
      </Select>
    </FormField>
  )
}

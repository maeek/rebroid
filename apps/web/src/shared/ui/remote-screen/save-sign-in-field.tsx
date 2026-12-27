'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Switch } from '@/components/ui/switch'

/** Whether the sign-in is saved once the computer accepted it. `replaces` is for a connection that has one already. */
export type SaveChoice = { checked: boolean; onCheckedChange: (checked: boolean) => void; replaces: boolean }

export const SaveSignInField = ({ checked, onCheckedChange, replaces }: SaveChoice) => {
  const t = useTranslations('remoteScreen.saveSignIn')
  return (
    <FormField
      layout='horizontal'
      label={t(replaces ? 'update' : 'save')}
      description={t(replaces ? 'updateHint' : 'saveHint')}
    >
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
    </FormField>
  )
}

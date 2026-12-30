'use client'

import { useState } from 'react'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  restoreAccountPolicyDefaultsAction,
  saveAccountPolicyAction,
  signOutEveryoneAction
} from '@/server/users/actions/account-policy-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { AccountPolicyFields, type AccountPolicyGroup } from './ui/account-policy-fields'
import type { AccountPolicy } from '@/shared/model/settings/account-policy'

export const AccountPolicyPageClient = ({
  initialPolicy,
  groups,
  loading = false
}: {
  initialPolicy: AccountPolicy
  groups: AccountPolicyGroup[]
  loading?: boolean
}) => {
  const p = useTranslations('settingsUsers.accountPolicy')
  const failureText = useFailureText()
  const form = useSavedDraft({
    saved: initialPolicy,
    toDraft: policy => policy,
    save: async policy => unwrapActionResult(await saveAccountPolicyAction(policy)),
    failed: p('saveFailed'),
    loading
  })
  const [signOutOpen, setSignOutOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)

  const restoreDefaults = async () => {
    const restored = await form.replace(async () => unwrapActionResult(await restoreAccountPolicyDefaultsAction()), {
      failed: p('restoreFailed')
    })
    if (!restored) return
    setRestoreOpen(false)
    toast({ title: p('restored'), variant: 'success' })
  }

  const signOutEveryone = async () => {
    setSigningOut(true)
    try {
      unwrapActionResult(await signOutEveryoneAction())
      await signOut({ callbackUrl: pagePath('/login'), redirect: true })
    } catch (error) {
      toast({ title: p('signOutEveryone.failed'), ...failureText.toastFields(error), variant: 'danger' })
      setSigningOut(false)
    }
  }

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/security/account-policy'
          description={p('description')}
        />
        <PageContent>
          <fieldset
            disabled={form.disabled}
            className='min-w-0'
          >
            <AccountPolicyFields
              policy={form.draft}
              groups={groups}
              loading={loading}
              onPolicyChange={form.change}
              onSignOutEveryone={() => setSignOutOpen(true)}
              onRestore={() => setRestoreOpen(true)}
              dirty={form.changeCount > 0}
            />
          </fieldset>
          <UnsavedChanges {...form.bar} />
        </PageContent>
        <ConfirmMutationDialog
          open={signOutOpen}
          onOpenChange={open => {
            if (!signingOut) setSignOutOpen(open)
          }}
          title={p('signOutEveryone.confirmTitle')}
          description={p('signOutEveryone.confirmDescription')}
          confirmLabel={p('signOutEveryone.title')}
          pendingLabel={p('signOutEveryone.pending')}
          pending={signingOut}
          onConfirm={() => void signOutEveryone()}
        />
        <ConfirmMutationDialog
          open={restoreOpen}
          onOpenChange={open => {
            if (!form.pending) setRestoreOpen(open)
          }}
          title={p('reset.confirmTitle')}
          description={p('reset.confirmDescription')}
          confirmLabel={p('reset.confirmAction')}
          pendingLabel={p('reset.pending')}
          pending={restoreOpen && form.pending}
          tone='warning'
          onConfirm={() => void restoreDefaults()}
        />
      </StandardPage>
    </FieldChangesProvider>
  )
}

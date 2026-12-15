'use client'

import { useState } from 'react'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import {
  restoreAccountPolicyDefaultsAction,
  saveAccountPolicyAction,
  signOutEveryoneAction
} from '@/server/users/actions/account-policy-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { countAccountPolicyChanges } from './account-policy-options'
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
  const t = useTranslations('settingsUsers')
  const p = useTranslations('settingsUsers.accountPolicy')
  const failureText = useFailureText()
  const [policy, setPolicy] = useState(initialPolicy)
  const [committed, setCommitted] = useState(initialPolicy)
  const [isSaving, setIsSaving] = useState(false)
  const [signOutOpen, setSignOutOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const saveFeedback = useSaveFeedback(JSON.stringify(policy))
  const changeCount = loading ? 0 : countAccountPolicyChanges(policy, committed)

  const savePolicy = async () => {
    saveFeedback.resetSaveFeedback()
    setIsSaving(true)
    try {
      const saved = unwrapActionResult(await saveAccountPolicyAction(policy))
      setPolicy(saved)
      setCommitted(saved)
      saveFeedback.confirmSaved(JSON.stringify(saved))
    } catch (error) {
      toast({ title: p('saveFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setIsSaving(false)
    }
  }

  const restoreDefaults = async () => {
    setIsSaving(true)
    try {
      const saved = unwrapActionResult(await restoreAccountPolicyDefaultsAction())
      setPolicy(saved)
      setCommitted(saved)
      setRestoreOpen(false)
      toast({ title: p('restored'), variant: 'success' })
    } catch (error) {
      toast({ title: p('restoreFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setIsSaving(false)
    }
  }

  const signOutEveryone = async () => {
    setSigningOut(true)
    try {
      unwrapActionResult(await signOutEveryoneAction())
      await signOut({ callbackUrl: '/login', redirect: true })
    } catch (error) {
      toast({ title: p('signOutEveryone.failed'), ...failureText.toastFields(error), variant: 'danger' })
      setSigningOut(false)
    }
  }

  return (
    <FieldChangesProvider
      value={policy}
      baseline={loading ? undefined : committed}
    >
      <StandardPage className='gap-2'>
        <CompactPageHeader
          section={{ label: t('page.section') }}
          title={p('title')}
          description={p('description')}
        />
        <PageContent>
          <fieldset
            disabled={loading || isSaving}
            className='min-w-0'
          >
            <AccountPolicyFields
              policy={policy}
              groups={groups}
              loading={loading}
              onPolicyChange={patch => setPolicy(current => ({ ...current, ...patch }))}
              onSignOutEveryone={() => setSignOutOpen(true)}
              onRestore={() => setRestoreOpen(true)}
              dirty={changeCount > 0}
            />
          </fieldset>
          <UnsavedChangesBar
            changeCount={changeCount}
            saving={isSaving && !restoreOpen}
            saved={saveFeedback.saved}
            onSave={() => void savePolicy()}
            onDiscard={() => setPolicy(committed)}
          />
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
            if (!isSaving) setRestoreOpen(open)
          }}
          title={p('reset.confirmTitle')}
          description={p('reset.confirmDescription')}
          confirmLabel={p('reset.confirmAction')}
          pendingLabel={p('reset.pending')}
          pending={restoreOpen && isSaving}
          tone='warning'
          onConfirm={() => void restoreDefaults()}
        />
      </StandardPage>
      <UnsavedChangesGuard
        dirty={changeCount > 0}
        onDiscard={() => setPolicy(committed)}
      />
    </FieldChangesProvider>
  )
}
